/**
 * Record what a sender chose, after they confirm they sent.
 *
 * Ids only: which options, which stance, which condition, and whether a
 * question was answered in the sender's own words. The words themselves never
 * reach this endpoint. The server derives the pseudonymous sender.
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { FEATURES } from '$lib/config/features';
import { api } from '$lib/convex';
import type { Id } from '$convex/_generated/dataModel';
import { serverMutation } from '$lib/server/convex-work-budget';
import { getInternalSecret } from '$lib/server/internal/secret-auth';
import { computePseudonymousId } from '$lib/core/privacy/pseudonymous-id';
import { BoundedJsonRequestError, readBoundedJsonRequest } from '$lib/server/bounded-json-request';
import { ISSUE_SHAPE_LIMITS } from '$convex/lib/issueShape';

const MAX_REQUEST_BYTES = 4 * 1024;
const TEMPLATE_ID_MAX_CHARS = 64;
const NO_STORE_HEADERS = { 'Cache-Control': 'private, no-store' } as const;

function respond(body: Record<string, unknown>, status = 200): Response {
	return json(body, { status, headers: NO_STORE_HEADERS });
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export const POST: RequestHandler = async ({ request, locals }) => {
	const session = locals.session;
	if (!session?.userId) return respond({ error: 'Authentication required' }, 401);
	if (!FEATURES.ISSUE_SENDS) return respond({ error: 'Not found' }, 404);

	let body: unknown;
	try {
		body = await readBoundedJsonRequest(request, MAX_REQUEST_BYTES, {
			maxArrayItems: ISSUE_SHAPE_LIMITS.questionsMax * ISSUE_SHAPE_LIMITS.optionsMax,
			maxDepth: 3,
			maxNodes: 48,
			maxObjectKeys: 4,
			maxStringBytes: TEMPLATE_ID_MAX_CHARS
		});
	} catch (cause) {
		if (cause instanceof BoundedJsonRequestError) {
			return respond({ error: cause.message }, cause.status);
		}
		return respond({ error: 'Invalid request body' }, 400);
	}
	if (
		!isRecord(body) ||
		typeof body.templateId !== 'string' ||
		body.templateId.length === 0 ||
		body.templateId.length > TEMPLATE_ID_MAX_CHARS ||
		!isRecord(body.selection)
	) {
		return respond({ error: 'templateId and selection are required' }, 400);
	}

	let pseudonymousId: string;
	try {
		pseudonymousId = computePseudonymousId(session.userId);
	} catch {
		return respond({ error: 'Service configuration error' }, 500);
	}

	try {
		await serverMutation(api.issueShapes.recordSendShape, {
			_secret: getInternalSecret(),
			pseudonymousId,
			templateId: body.templateId as Id<'templates'>,
			selection: body.selection
		});
		return respond({ recorded: true });
	} catch (cause) {
		const message = cause instanceof Error ? cause.message : '';
		if (message.includes('SEND_SHAPE_TEMPLATE_INELIGIBLE')) {
			return respond({ error: 'Issue not found' }, 404);
		}
		if (message.includes('SEND_SHAPE_') || message.includes('ArgumentValidationError')) {
			return respond({ error: 'Invalid selection' }, 400);
		}
		console.error('[issues/send-shape] Error:', message);
		return respond({ error: 'Could not record your answers' }, 500);
	}
};
