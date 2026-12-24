/**
 * Issue shapes and the selections senders make against them.
 * Used by: src/routes/api/templates/+server.ts (write a shape at publication),
 * src/routes/s/[slug]/+page.server.ts (read), src/routes/api/templates/issue/compose-send
 * (read the drafting brief), src/routes/api/templates/issue/send-shape (record).
 *
 * Every function is callable only by the SvelteKit server.
 */

import { query, mutation, type QueryCtx } from './_generated/server';
import { v } from 'convex/values';
import type { Doc, Id } from './_generated/dataModel';
import { requireInternalSecret } from './_internalAuth';
import {
	ISSUE_SHAPE_VERSION,
	normalizeIssueShape,
	normalizeSendSelection,
	tallySendSelections,
	toPublicIssueShape,
	type IssueShape
} from './lib/issueShape';

const PSEUDONYMOUS_ID = /^[0-9a-f]{64}$/u;
const ISSUE_SHAPE_INPUT_MAX_BYTES = 16 * 1024;
/**
 * Rows read for one tally. Beyond this the tally counts the first rows only and
 * reports itself as capped; an issue that outgrows it needs maintained counters,
 * not a wider read.
 */
const SEND_SHAPE_TALLY_MAX = 500;

function publishedSourceNums(template: Doc<'templates'>): number[] {
	const sources: unknown = template.sources;
	if (!Array.isArray(sources)) return [];
	const nums: number[] = [];
	for (const source of sources) {
		const num = (source as { num?: unknown } | null)?.num;
		if (typeof num === 'number' && Number.isFinite(num)) nums.push(num);
	}
	return nums;
}

function isPublished(template: Doc<'templates'> | null): template is Doc<'templates'> {
	return template !== null && template.status === 'published' && template.isPublic === true;
}

async function readShape(ctx: QueryCtx, template: Doc<'templates'>): Promise<IssueShape | null> {
	const row = await ctx.db
		.query('issueShapes')
		.withIndex('by_templateId', (q) => q.eq('templateId', template._id))
		.first();
	if (!row || row.shapeVersion !== ISSUE_SHAPE_VERSION) return null;
	// Re-validated on read: `shape` is `v.any()` on disk, and a stored evidence
	// point whose source has since left the template must stop being shown.
	return normalizeIssueShape(row.shape, publishedSourceNums(template));
}

/**
 * Store the shape generated for a template its author just published.
 * Replaces any earlier shape for the same template.
 */
export const upsertForTemplate = mutation({
	args: {
		_secret: v.string(),
		templateId: v.id('templates'),
		expectedUserId: v.id('users'),
		shape: v.any()
	},
	handler: async (ctx, { _secret, templateId, expectedUserId, shape }) => {
		requireInternalSecret(_secret);
		if (JSON.stringify(shape ?? null).length > ISSUE_SHAPE_INPUT_MAX_BYTES) {
			throw new Error('ISSUE_SHAPE_INPUT_TOO_LARGE');
		}
		const template = await ctx.db.get(templateId);
		if (!template || template.userId !== expectedUserId) {
			throw new Error('ISSUE_SHAPE_TEMPLATE_INELIGIBLE');
		}
		const normalized = normalizeIssueShape(shape, publishedSourceNums(template));
		if (!normalized) throw new Error('ISSUE_SHAPE_INVALID');

		const existing = await ctx.db
			.query('issueShapes')
			.withIndex('by_templateId', (q) => q.eq('templateId', templateId))
			.first();
		const document = {
			templateId,
			shapeVersion: ISSUE_SHAPE_VERSION,
			shape: normalized,
			updatedAt: Date.now()
		};
		if (existing) {
			await ctx.db.replace(existing._id, document);
			return { created: false };
		}
		await ctx.db.insert('issueShapes', document);
		return { created: true };
	}
});

/**
 * The shape for a published, public issue, or `null`.
 *
 * `includeDigest` is for the drafting endpoint only; the page asks without it
 * and never receives the drafting brief.
 */
export const getPublishedBySlug = query({
	args: {
		_secret: v.string(),
		slug: v.string(),
		includeDigest: v.optional(v.boolean())
	},
	handler: async (ctx, { _secret, slug, includeDigest }) => {
		requireInternalSecret(_secret);
		if (slug.length === 0 || slug.length > 200) return null;
		const template = await ctx.db
			.query('templates')
			.withIndex('by_slug', (q) => q.eq('slug', slug))
			.first();
		if (!isPublished(template)) return null;
		const shape = await readShape(ctx, template);
		if (!shape) return null;
		return {
			templateId: template._id,
			title: template.title,
			shape: includeDigest === true ? shape : toPublicIssueShape(shape),
			// Only the sources an evidence point cites, so the drafting endpoint
			// can attach a link without reading the whole template.
			sources: evidenceSources(template, shape)
		};
	}
});

function evidenceSources(
	template: Doc<'templates'>,
	shape: IssueShape
): { num: number; title: string; url: string }[] {
	const cited = new Set(shape.evidence.map((point) => point.sourceNum));
	const sources: unknown = template.sources;
	if (!Array.isArray(sources)) return [];
	const result: { num: number; title: string; url: string }[] = [];
	for (const source of sources) {
		const candidate = source as { num?: unknown; title?: unknown; url?: unknown } | null;
		if (
			candidate &&
			typeof candidate.num === 'number' &&
			cited.has(candidate.num) &&
			typeof candidate.title === 'string' &&
			typeof candidate.url === 'string'
		) {
			result.push({ num: candidate.num, title: candidate.title, url: candidate.url });
		}
	}
	return result;
}

/**
 * Record what one sender chose. One row per sender per issue; a later send
 * replaces the earlier selection, so tallies count people rather than clicks.
 */
export const recordSendShape = mutation({
	args: {
		_secret: v.string(),
		pseudonymousId: v.string(),
		templateId: v.id('templates'),
		selection: v.any()
	},
	handler: async (ctx, { _secret, pseudonymousId, templateId, selection }) => {
		requireInternalSecret(_secret);
		if (!PSEUDONYMOUS_ID.test(pseudonymousId)) throw new Error('SEND_SHAPE_PSEUDONYM_INVALID');
		const template = await ctx.db.get(templateId);
		if (!isPublished(template)) throw new Error('SEND_SHAPE_TEMPLATE_INELIGIBLE');
		const shape = await readShape(ctx, template);
		if (!shape) throw new Error('SEND_SHAPE_TEMPLATE_INELIGIBLE');
		const normalized = normalizeSendSelection(shape, selection);
		if (!normalized) throw new Error('SEND_SHAPE_SELECTION_INVALID');

		const existing = await ctx.db
			.query('sendShapes')
			.withIndex('by_templateId_pseudonymousId', (q) =>
				q.eq('templateId', templateId).eq('pseudonymousId', pseudonymousId)
			)
			.first();
		const document = {
			templateId,
			pseudonymousId,
			shapeVersion: ISSUE_SHAPE_VERSION,
			optionIds: normalized.optionIds,
			otherQuestionIds: normalized.otherQuestionIds,
			stance: normalized.stance,
			...(normalized.conditionId !== null ? { conditionId: normalized.conditionId } : {}),
			updatedAt: Date.now()
		};
		if (existing) {
			await ctx.db.replace(existing._id, document);
			return { created: false };
		}
		await ctx.db.insert('sendShapes', document);
		return { created: true };
	}
});

/**
 * How senders answered, floored for publication. `null` when the issue has no
 * shape. Counts below the floor come back as `null`, never as small numbers.
 */
export const getTallies = query({
	args: {
		_secret: v.string(),
		templateId: v.id('templates')
	},
	handler: async (ctx, { _secret, templateId }) => {
		requireInternalSecret(_secret);
		const template = await ctx.db.get(templateId as Id<'templates'>);
		if (!isPublished(template)) return null;
		const shape = await readShape(ctx, template);
		if (!shape) return null;
		const rows = await ctx.db
			.query('sendShapes')
			.withIndex('by_templateId', (q) => q.eq('templateId', templateId))
			.take(SEND_SHAPE_TALLY_MAX);
		const tallies = tallySendSelections(
			shape,
			rows
				.filter((row) => row.shapeVersion === ISSUE_SHAPE_VERSION)
				.map((row) => ({
					optionIds: row.optionIds,
					stance: row.stance,
					conditionId: row.conditionId ?? null
				}))
		);
		return { ...tallies, capped: rows.length === SEND_SHAPE_TALLY_MAX };
	}
});
