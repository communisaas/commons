import { beforeEach, describe, expect, it, vi } from 'vitest';

const { features, mockServerQuery, mockEnforce, mockModerate, mockCompose, mockLog } = vi.hoisted(
	() => ({
		features: { ISSUE_SENDS: true },
		mockServerQuery: vi.fn(),
		mockEnforce: vi.fn(),
		mockModerate: vi.fn(),
		mockCompose: vi.fn(),
		mockLog: vi.fn()
	})
);

vi.mock('$lib/config/features', () => ({ FEATURES: features }));
vi.mock('$lib/convex', () => ({
	api: { issueShapes: { getPublishedBySlug: 'issueShapes:getPublishedBySlug' } }
}));
vi.mock('$lib/server/convex-work-budget', () => ({
	serverQuery: (...args: unknown[]) => mockServerQuery(...args)
}));
vi.mock('$lib/server/internal/secret-auth', () => ({ getInternalSecret: () => 'secret' }));
vi.mock('$lib/core/server/moderation', () => ({
	moderatePersonalization: (...args: unknown[]) => mockModerate(...args)
}));
vi.mock('$lib/core/agents/agents/send-composer', () => ({
	composeSend: (...args: unknown[]) => mockCompose(...args)
}));
vi.mock('$lib/server/llm-cost-protection', () => ({
	enforceLLMRateLimit: (...args: unknown[]) => mockEnforce(...args),
	rateLimitResponse: () => new Response('rate limited', { status: 429 }),
	addRateLimitHeaders: () => undefined,
	getUserContext: () => ({ userId: 'user_1' }),
	logLLMOperation: (...args: unknown[]) => mockLog(...args)
}));

import { POST } from '../../../src/routes/api/templates/issue/compose-send/+server';

const shape = {
	version: 1,
	ask: 'Vote no on the rezoning.',
	digest: 'The council votes next week.',
	evidence: [{ id: 'e1', claim: 'The lot hosts a weekly market.', sourceNum: 1 }],
	questions: [
		{
			id: 'q1',
			prompt: 'What matters most to you?',
			multi: false,
			options: [
				{ id: 'q1a', label: 'The market' },
				{ id: 'q1b', label: 'Traffic' }
			]
		},
		{
			id: 'q2',
			prompt: 'How does this reach you?',
			multi: true,
			options: [
				{ id: 'q2a', label: 'I live nearby' },
				{ id: 'q2b', label: 'I work nearby' }
			]
		}
	],
	conditions: [{ id: 'c1', label: 'Keep the market open' }]
};
const sources = [{ num: 1, title: 'Market report', url: 'https://example.org/market' }];

const baseSelection = {
	optionIds: ['q1a'],
	otherQuestionIds: [],
	stance: 'oppose',
	conditionId: null
};

function event(body: unknown, session: { userId: string } | null = { userId: 'user_1' }) {
	return {
		request: new Request('https://commons.email/api/templates/issue/compose-send', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: typeof body === 'string' ? body : JSON.stringify(body)
		}),
		url: new URL('https://commons.email/api/templates/issue/compose-send'),
		locals: { session, user: session ? { id: session.userId, trust_tier: 1 } : null }
	} as never;
}

describe('POST /api/templates/issue/compose-send', () => {
	beforeEach(() => {
		features.ISSUE_SENDS = true;
		for (const mock of [mockServerQuery, mockEnforce, mockModerate, mockCompose, mockLog]) {
			mock.mockReset();
		}
		mockServerQuery.mockResolvedValue({
			templateId: 'tpl_1',
			title: 'Save the lot',
			shape,
			sources
		});
		mockEnforce.mockResolvedValue({ allowed: true });
		mockModerate.mockResolvedValue({ approved: true });
		mockCompose.mockResolvedValue({ draft: 'I oppose this.', tokenUsage: undefined });
	});

	it('refuses a signed-out caller before any read or provider work', async () => {
		const response = await POST(event({ slug: 'save-the-lot', selection: baseSelection }, null));
		expect(response.status).toBe(401);
		expect(mockServerQuery).not.toHaveBeenCalled();
		expect(mockEnforce).not.toHaveBeenCalled();
	});

	it('is absent while the feature is off', async () => {
		features.ISSUE_SENDS = false;
		const response = await POST(event({ slug: 'save-the-lot', selection: baseSelection }));
		expect(response.status).toBe(404);
		expect(mockServerQuery).not.toHaveBeenCalled();
	});

	it('rejects an invalid slug without reading the issue', async () => {
		const response = await POST(event({ slug: '../etc', selection: baseSelection }));
		expect(response.status).toBe(400);
		expect(mockServerQuery).not.toHaveBeenCalled();
	});

	it('returns 404 for an issue that has no questions', async () => {
		mockServerQuery.mockResolvedValue(null);
		const response = await POST(event({ slug: 'save-the-lot', selection: baseSelection }));
		expect(response.status).toBe(404);
		expect(mockEnforce).not.toHaveBeenCalled();
	});

	it('rejects ids the issue did not mint before reserving provider capacity', async () => {
		const response = await POST(
			event({ slug: 'save-the-lot', selection: { ...baseSelection, optionIds: ['zz'] } })
		);
		expect(response.status).toBe(400);
		expect(mockEnforce).not.toHaveBeenCalled();
		expect(mockCompose).not.toHaveBeenCalled();
	});

	it('rejects two options on a single-choice question', async () => {
		const response = await POST(
			event({ slug: 'save-the-lot', selection: { ...baseSelection, optionIds: ['q1a', 'q1b'] } })
		);
		expect(response.status).toBe(400);
		expect(mockEnforce).not.toHaveBeenCalled();
	});

	it('rejects over-long own words and an empty submission before reserving', async () => {
		const tooLong = await POST(
			event({ slug: 'save-the-lot', selection: baseSelection, ownWords: 'x'.repeat(801) })
		);
		expect(tooLong.status).toBe(400);

		const empty = await POST(
			event({ slug: 'save-the-lot', selection: { ...baseSelection, optionIds: [] } })
		);
		expect(empty.status).toBe(400);
		expect(mockEnforce).not.toHaveBeenCalled();
	});

	it('requires the text behind an own-words answer and a different condition', async () => {
		const missingOther = await POST(
			event({
				slug: 'save-the-lot',
				selection: { ...baseSelection, optionIds: [], otherQuestionIds: ['q1'] }
			})
		);
		expect(missingOther.status).toBe(400);

		const missingCondition = await POST(
			event({
				slug: 'save-the-lot',
				selection: { ...baseSelection, stance: 'conditional', conditionId: 'other' }
			})
		);
		expect(missingCondition.status).toBe(400);
		expect(mockEnforce).not.toHaveBeenCalled();
	});

	it('performs no model or review call when admission is refused', async () => {
		mockEnforce.mockResolvedValue({ allowed: false });
		const response = await POST(
			event({ slug: 'save-the-lot', selection: baseSelection, ownWords: 'My own words.' })
		);
		expect(response.status).toBe(429);
		expect(mockModerate).not.toHaveBeenCalled();
		expect(mockCompose).not.toHaveBeenCalled();
	});

	it('skips the review when the sender typed nothing', async () => {
		const candidate = event({ slug: 'save-the-lot', selection: baseSelection });
		const response = await POST(candidate);
		expect(response.status).toBe(200);
		expect(mockEnforce).toHaveBeenCalledWith(candidate, 'send-compose');
		expect(mockModerate).not.toHaveBeenCalled();
		await expect(response.json()).resolves.toEqual({
			draft: 'I oppose this.',
			selection: baseSelection
		});
		expect(response.headers.get('cache-control')).toBe('private, no-store');
	});

	it('reviews every typed string, then composes with the full brief', async () => {
		const response = await POST(
			event({
				slug: 'save-the-lot',
				selection: {
					optionIds: ['q2a'],
					otherQuestionIds: ['q1'],
					stance: 'conditional',
					conditionId: 'other'
				},
				otherAnswers: { q1: 'The trees', q2: 'ignored' },
				conditionText: 'Only with a traffic study',
				ownWords: 'My kids learned to ride bikes there.'
			})
		);
		expect(response.status).toBe(200);
		expect(mockServerQuery.mock.calls[0][1]).toEqual({
			_secret: 'secret',
			slug: 'save-the-lot',
			includeDigest: true
		});
		expect(mockModerate.mock.calls[0][0]).toBe(
			'The trees\nOnly with a traffic study\nMy kids learned to ride bikes there.'
		);
		expect(mockModerate.mock.invocationCallOrder[0]).toBeLessThan(
			mockCompose.mock.invocationCallOrder[0]
		);
		expect(mockCompose.mock.calls[0][0]).toMatchObject({
			title: 'Save the lot',
			shape,
			sources,
			otherAnswers: { q1: 'The trees' },
			conditionText: 'Only with a traffic study',
			ownWords: 'My kids learned to ride bikes there.',
			issueUrl: 'https://commons.email/s/save-the-lot'
		});
	});

	it('drops condition text that does not belong to the chosen condition', async () => {
		await POST(
			event({
				slug: 'save-the-lot',
				selection: { ...baseSelection, stance: 'conditional', conditionId: 'c1' },
				conditionText: 'Stray text'
			})
		);
		expect(mockModerate).not.toHaveBeenCalled();
		expect(mockCompose.mock.calls[0][0].conditionText).toBeNull();
	});

	it('does not compose from words that fail review', async () => {
		mockModerate.mockResolvedValue({ approved: false });
		const response = await POST(
			event({ slug: 'save-the-lot', selection: baseSelection, ownWords: 'Bad words.' })
		);
		expect(response.status).toBe(400);
		expect(mockCompose).not.toHaveBeenCalled();
		expect(mockLog).toHaveBeenCalledWith(
			'send-compose',
			expect.anything(),
			expect.objectContaining({ success: false })
		);
	});

	it('reports an empty draft and a provider failure without leaking detail', async () => {
		mockCompose.mockResolvedValueOnce({ draft: null, tokenUsage: undefined });
		const empty = await POST(event({ slug: 'save-the-lot', selection: baseSelection }));
		expect(empty.status).toBe(502);

		mockCompose.mockRejectedValueOnce(new Error('upstream key abc123'));
		const failed = await POST(event({ slug: 'save-the-lot', selection: baseSelection }));
		expect(failed.status).toBe(503);
		expect(JSON.stringify(await failed.json())).not.toContain('abc123');
	});
});
