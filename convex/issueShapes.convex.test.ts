/// <reference types="vite/client" />

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { convexTest } from 'convex-test';

import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import schema from './schema';

const modules = import.meta.glob(['./**/*.ts', '!./**/*.test.ts']);
const SECRET = 'issue-shapes-test-secret-0123456789abcdef';
const NOW = Date.parse('2026-12-24T00:00:00.000Z');

type Harness = ReturnType<typeof convexTest>;

const shape = {
	ask: 'Vote no on the rezoning of the Alder Street lot.',
	digest: 'The council votes next month on rezoning a public lot for private parking.',
	evidence: [
		{ claim: 'The lot hosts a weekly market.', sourceNum: 1 },
		{ claim: 'An unpublished claim.', sourceNum: 5 }
	],
	questions: [
		{
			prompt: 'What matters most to you here?',
			multi: false,
			options: ['Losing the market', 'More traffic']
		}
	],
	conditions: ['the market keeps its space']
};

async function seed(t: Harness, options: { isPublic?: boolean } = {}) {
	return t.run(async (ctx) => {
		const user = (subject: string) =>
			ctx.db.insert('users', {
				tokenIdentifier: `https://issuer.example|${subject}`,
				email: `${subject}@example.org`,
				updatedAt: NOW,
				isVerified: true,
				authorityLevel: 1,
				trustTier: 1,
				trustScore: 0,
				reputationTier: 'novice',
				districtVerified: false,
				templatesContributed: 0,
				templateAdoptionRate: 0,
				peerEndorsements: 0,
				activeMonths: 1,
				profileVisibility: 'private'
			});
		const ownerId = await user('owner');
		const strangerId = await user('stranger');
		const templateId = await ctx.db.insert('templates', {
			slug: 'alder-street-lot',
			title: 'Keep the Alder Street lot public',
			description: 'Rezoning fixture',
			type: 'email',
			deliveryMethod: 'email' as const,
			preview: 'Preview',
			messageBody: 'Message',
			deliveryConfig: {},
			recipientConfig: {},
			sources: [{ num: 1, title: 'Market report', url: 'https://example.org/market', type: 'web' }],
			status: options.isPublic === false ? 'draft' : 'published',
			isPublic: options.isPublic !== false,
			verifiedSends: 0,
			uniqueDistricts: 0,
			embeddingVersion: 'test-v1',
			flaggedByModeration: false,
			consensusApproved: true,
			reputationDelta: 0,
			reputationApplied: false,
			updatedAt: NOW,
			userId: ownerId
		});
		return { ownerId, strangerId, templateId };
	});
}

const pseudonym = (index: number) => index.toString(16).padStart(64, '0');

describe('issue shapes', () => {
	beforeEach(() => {
		vi.stubEnv('INTERNAL_API_SECRET', SECRET);
		vi.stubEnv('INTERNAL_API_SECRET_PREVIOUS', '');
	});

	it('refuses every function without the internal secret', async () => {
		const t = convexTest(schema, modules);
		const { templateId } = await seed(t);
		await expect(
			t.query(api.issueShapes.getPublishedBySlug, { _secret: 'wrong', slug: 'alder-street-lot' })
		).rejects.toThrow();
		await expect(
			t.query(api.issueShapes.getTallies, { _secret: 'wrong', templateId })
		).rejects.toThrow();
	});

	it('stores a shape only for the template owner, and serves it without the brief', async () => {
		const t = convexTest(schema, modules);
		const { ownerId, strangerId, templateId } = await seed(t);

		await expect(
			t.mutation(api.issueShapes.upsertForTemplate, {
				_secret: SECRET,
				templateId,
				expectedUserId: strangerId,
				shape
			})
		).rejects.toThrow('ISSUE_SHAPE_TEMPLATE_INELIGIBLE');
		await expect(
			t.mutation(api.issueShapes.upsertForTemplate, {
				_secret: SECRET,
				templateId,
				expectedUserId: ownerId,
				shape: { ...shape, questions: [] }
			})
		).rejects.toThrow('ISSUE_SHAPE_INVALID');
		await expect(
			t.mutation(api.issueShapes.upsertForTemplate, {
				_secret: SECRET,
				templateId,
				expectedUserId: ownerId,
				shape
			})
		).resolves.toEqual({ created: true });
		await expect(
			t.mutation(api.issueShapes.upsertForTemplate, {
				_secret: SECRET,
				templateId,
				expectedUserId: ownerId,
				shape
			})
		).resolves.toEqual({ created: false });

		const page = await t.query(api.issueShapes.getPublishedBySlug, {
			_secret: SECRET,
			slug: 'alder-street-lot'
		});
		expect(page?.shape).not.toHaveProperty('digest');
		expect(page?.shape.evidence).toHaveLength(1);
		expect(page?.sources).toEqual([
			{ num: 1, title: 'Market report', url: 'https://example.org/market' }
		]);

		const drafting = await t.query(api.issueShapes.getPublishedBySlug, {
			_secret: SECRET,
			slug: 'alder-street-lot',
			includeDigest: true
		});
		expect(drafting?.shape.digest).toBe(shape.digest);
	});

	it('serves nothing for an unpublished template or one with no shape', async () => {
		const t = convexTest(schema, modules);
		const { ownerId, templateId } = await seed(t, { isPublic: false });
		await t.mutation(api.issueShapes.upsertForTemplate, {
			_secret: SECRET,
			templateId,
			expectedUserId: ownerId,
			shape
		});
		await expect(
			t.query(api.issueShapes.getPublishedBySlug, { _secret: SECRET, slug: 'alder-street-lot' })
		).resolves.toBeNull();
		await expect(
			t.query(api.issueShapes.getPublishedBySlug, { _secret: SECRET, slug: 'no-such-issue' })
		).resolves.toBeNull();
		await expect(
			t.mutation(api.issueShapes.recordSendShape, {
				_secret: SECRET,
				pseudonymousId: pseudonym(1),
				templateId,
				selection: { optionIds: ['q1a'], otherQuestionIds: [], stance: 'support' }
			})
		).rejects.toThrow('SEND_SHAPE_TEMPLATE_INELIGIBLE');
	});

	it('keeps one selection per sender and publishes tallies only above the floor', async () => {
		const t = convexTest(schema, modules);
		const { ownerId, templateId } = await seed(t);
		await t.mutation(api.issueShapes.upsertForTemplate, {
			_secret: SECRET,
			templateId,
			expectedUserId: ownerId,
			shape
		});
		const record = (index: number, optionId: string) =>
			t.mutation(api.issueShapes.recordSendShape, {
				_secret: SECRET,
				pseudonymousId: pseudonym(index),
				templateId: templateId as Id<'templates'>,
				selection: { optionIds: [optionId], otherQuestionIds: [], stance: 'support' }
			});

		await expect(record(1, 'q9z')).rejects.toThrow('SEND_SHAPE_SELECTION_INVALID');
		await expect(
			t.mutation(api.issueShapes.recordSendShape, {
				_secret: SECRET,
				pseudonymousId: 'not-a-pseudonym',
				templateId,
				selection: { optionIds: ['q1a'], otherQuestionIds: [], stance: 'support' }
			})
		).rejects.toThrow('SEND_SHAPE_PSEUDONYM_INVALID');

		await expect(record(1, 'q1a')).resolves.toEqual({ created: true });
		// The same sender again replaces their row rather than adding one.
		await expect(record(1, 'q1b')).resolves.toEqual({ created: false });
		for (let index = 2; index <= 4; index++) await record(index, 'q1a');

		const below = await t.query(api.issueShapes.getTallies, { _secret: SECRET, templateId });
		expect(below?.total).toBeNull();

		for (let index = 5; index <= 7; index++) await record(index, 'q1a');
		const above = await t.query(api.issueShapes.getTallies, { _secret: SECRET, templateId });
		expect(above).toMatchObject({ total: 7, capped: false });
		expect(above?.options.q1a).toBe(6);
		expect(above?.options.q1b).toBeNull();
	});
});
