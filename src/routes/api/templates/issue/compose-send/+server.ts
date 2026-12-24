/**
 * Draft one sender's own message about an issue.
 *
 * The browser sends ids for what the sender tapped and the few strings they
 * typed. The server reads the issue's brief, checks the ids against it,
 * reviews the typed strings, and returns a draft. Nothing the sender typed and
 * nothing the model wrote is stored: the draft goes back to the page, where the
 * sender edits it and sends it from their own mail client.
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { FEATURES } from '$lib/config/features';
import { api } from '$lib/convex';
import { serverQuery } from '$lib/server/convex-work-budget';
import { getInternalSecret } from '$lib/server/internal/secret-auth';
import { requireAuthenticatedAgentRequest } from '$lib/server/agent-request-authority';
import { BoundedJsonRequestError, readBoundedJsonRequest } from '$lib/server/bounded-json-request';
import { isValidPublicTemplateSlug } from '$lib/server/public-template-detail-path';
import { moderatePersonalization } from '$lib/core/server/moderation';
import { composeSend } from '$lib/core/agents/agents/send-composer';
import {
	addRateLimitHeaders,
	enforceLLMRateLimit,
	getUserContext,
	logLLMOperation,
	rateLimitResponse
} from '$lib/server/llm-cost-protection';
import {
	ISSUE_SHAPE_LIMITS,
	OTHER_CONDITION_ID,
	SEND_TEXT_LIMITS,
	normalizeSendSelection,
	type IssueShape
} from '$convex/lib/issueShape';

const MAX_REQUEST_BYTES = 12 * 1024;
const NO_STORE_HEADERS = { 'Cache-Control': 'private, no-store' } as const;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/gu;

function respond(body: Record<string, unknown>, status = 200, headers?: Headers): Response {
	const merged = new Headers(headers);
	for (const [name, value] of Object.entries(NO_STORE_HEADERS)) merged.set(name, value);
	return json(body, { status, headers: merged });
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** A typed string within its cap, or `null` when it is not usable. */
function typedText(value: unknown, maxChars: number): string | null {
	if (value === undefined || value === null) return '';
	if (typeof value !== 'string') return null;
	const text = value.replace(CONTROL_CHARACTERS, '').trim();
	return text.length > maxChars ? null : text;
}

export const POST: RequestHandler = async (event) => {
	const userId = requireAuthenticatedAgentRequest(event);
	if (userId instanceof Response) return userId;
	if (!FEATURES.ISSUE_SENDS) return respond({ error: 'Not found' }, 404);

	let body: unknown;
	try {
		body = await readBoundedJsonRequest(event.request, MAX_REQUEST_BYTES, {
			maxArrayItems: ISSUE_SHAPE_LIMITS.questionsMax * ISSUE_SHAPE_LIMITS.optionsMax,
			maxDepth: 3,
			maxNodes: 64,
			maxObjectKeys: 5,
			maxStringBytes: SEND_TEXT_LIMITS.ownWordsChars * 4
		});
	} catch (cause) {
		if (cause instanceof BoundedJsonRequestError) {
			return respond({ error: cause.message }, cause.status);
		}
		return respond({ error: 'Invalid request body' }, 400);
	}
	if (!isRecord(body) || !isValidPublicTemplateSlug(body.slug)) {
		return respond({ error: 'A valid issue is required' }, 400);
	}

	const issue = await serverQuery(api.issueShapes.getPublishedBySlug, {
		_secret: getInternalSecret(),
		slug: body.slug,
		includeDigest: true
	});
	if (!issue) return respond({ error: 'This issue does not take shaped messages' }, 404);
	const shape = issue.shape as IssueShape;

	const selection = normalizeSendSelection(shape, body.selection);
	if (!selection) return respond({ error: 'Those answers do not match this issue' }, 400);

	const ownWords = typedText(body.ownWords, SEND_TEXT_LIMITS.ownWordsChars);
	const conditionText = typedText(body.conditionText, SEND_TEXT_LIMITS.conditionChars);
	if (ownWords === null || conditionText === null) {
		return respond({ error: 'That text is too long' }, 400);
	}
	if (selection.conditionId === OTHER_CONDITION_ID && !conditionText) {
		return respond({ error: 'Say what your condition is' }, 400);
	}

	const rawOther = body.otherAnswers === undefined ? {} : body.otherAnswers;
	if (!isRecord(rawOther)) return respond({ error: 'Invalid answers' }, 400);
	const otherAnswers: Record<string, string> = {};
	for (const questionId of selection.otherQuestionIds) {
		const answer = typedText(rawOther[questionId], SEND_TEXT_LIMITS.otherAnswerChars);
		if (!answer) return respond({ error: 'Write your own answer or pick one' }, 400);
		otherAnswers[questionId] = answer;
	}

	const hasAnswer = selection.optionIds.length > 0 || selection.otherQuestionIds.length > 0;
	if (!hasAnswer && !ownWords) {
		return respond({ error: 'Answer at least one question or add your own words' }, 400);
	}

	const rateLimitCheck = await enforceLLMRateLimit(event, 'send-compose');
	if (!rateLimitCheck.allowed) return rateLimitResponse(rateLimitCheck);
	const headers = new Headers();
	addRateLimitHeaders(headers, rateLimitCheck);

	const startedAt = Date.now();
	const context = getUserContext(event);

	// Everything the sender typed is reviewed before a model reads it. Tapped
	// options were reviewed when the issue was published.
	const typed = [
		...Object.values(otherAnswers),
		selection.conditionId === OTHER_CONDITION_ID ? conditionText : '',
		ownWords
	]
		.filter((entry) => entry.length > 0)
		.join('\n');
	try {
		if (typed) {
			const review = await moderatePersonalization(typed, { signal: event.request.signal });
			if (!review.approved) {
				logLLMOperation('send-compose', context, {
					durationMs: Date.now() - startedAt,
					success: false
				});
				return respond(
					{ error: 'Your words could not be used as written. Edit them and try again.' },
					400,
					headers
				);
			}
		}

		const result = await composeSend({
			title: issue.title,
			shape,
			sources: issue.sources,
			selection,
			otherAnswers,
			conditionText: selection.conditionId === OTHER_CONDITION_ID ? conditionText : null,
			ownWords,
			issueUrl: `${event.url.origin}/s/${body.slug}`,
			signal: event.request.signal
		});
		logLLMOperation('send-compose', context, {
			durationMs: Date.now() - startedAt,
			success: result.draft !== null,
			tokenUsage: result.tokenUsage
		});
		if (!result.draft) {
			return respond({ error: 'No draft came back. Try again.' }, 502, headers);
		}
		return respond({ draft: result.draft, selection }, 200, headers);
	} catch (cause) {
		console.error('[issues/compose-send] Error:', cause instanceof Error ? cause.message : cause);
		logLLMOperation('send-compose', context, {
			durationMs: Date.now() - startedAt,
			success: false
		});
		return respond(
			{ error: 'Drafting is unavailable right now', code: 'compose_unavailable' },
			503,
			headers
		);
	}
};
