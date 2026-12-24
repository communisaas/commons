import { beforeEach, describe, expect, it, vi } from 'vitest';

const { features, mockServerMutation, mockPseudonym } = vi.hoisted(() => ({
	features: { ISSUE_SENDS: true },
	mockServerMutation: vi.fn(),
	mockPseudonym: vi.fn()
}));

vi.mock('$lib/config/features', () => ({ FEATURES: features }));
vi.mock('$lib/convex', () => ({
	api: { issueShapes: { recordSendShape: 'issueShapes:recordSendShape' } }
}));
vi.mock('$lib/server/convex-work-budget', () => ({
	serverMutation: (...args: unknown[]) => mockServerMutation(...args)
}));
vi.mock('$lib/server/internal/secret-auth', () => ({ getInternalSecret: () => 'secret' }));
vi.mock('$lib/core/privacy/pseudonymous-id', () => ({
	computePseudonymousId: (...args: unknown[]) => mockPseudonym(...args)
}));

import { POST } from '../../../src/routes/api/templates/issue/send-shape/+server';

const selection = { optionIds: ['q1a'], otherQuestionIds: [], stance: 'oppose', conditionId: null };

function event(body: unknown, session: { userId: string } | null = { userId: 'user_1' }) {
	return {
		request: new Request('https://commons.email/api/templates/issue/send-shape', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body)
		}),
		locals: { session }
	} as never;
}

describe('POST /api/templates/issue/send-shape', () => {
	beforeEach(() => {
		features.ISSUE_SENDS = true;
		mockServerMutation.mockReset();
		mockPseudonym.mockReset();
		mockServerMutation.mockResolvedValue(null);
		mockPseudonym.mockReturnValue('pseudo_1');
	});

	it('requires a session and the feature', async () => {
		expect((await POST(event({ templateId: 'tpl_1', selection }, null))).status).toBe(401);
		features.ISSUE_SENDS = false;
		expect((await POST(event({ templateId: 'tpl_1', selection }))).status).toBe(404);
		expect(mockServerMutation).not.toHaveBeenCalled();
	});

	it('rejects a body without a template id or a selection', async () => {
		expect((await POST(event({ selection }))).status).toBe(400);
		expect((await POST(event({ templateId: 'tpl_1' }))).status).toBe(400);
		expect((await POST(event({ templateId: 'x'.repeat(65), selection }))).status).toBe(400);
		expect(mockServerMutation).not.toHaveBeenCalled();
	});

	it('records ids under a server-derived pseudonym, never the user id', async () => {
		const response = await POST(event({ templateId: 'tpl_1', selection }));
		expect(response.status).toBe(200);
		expect(mockPseudonym).toHaveBeenCalledWith('user_1');
		expect(mockServerMutation.mock.calls[0][1]).toEqual({
			_secret: 'secret',
			pseudonymousId: 'pseudo_1',
			templateId: 'tpl_1',
			selection
		});
		expect(JSON.stringify(mockServerMutation.mock.calls[0][1])).not.toContain('user_1');
	});

	it('maps refusals from the data layer to client errors', async () => {
		mockServerMutation.mockRejectedValueOnce(new Error('SEND_SHAPE_TEMPLATE_INELIGIBLE'));
		expect((await POST(event({ templateId: 'tpl_1', selection }))).status).toBe(404);

		mockServerMutation.mockRejectedValueOnce(new Error('SEND_SHAPE_INVALID_SELECTION'));
		expect((await POST(event({ templateId: 'tpl_1', selection }))).status).toBe(400);

		mockServerMutation.mockRejectedValueOnce(new Error('connection reset'));
		expect((await POST(event({ templateId: 'tpl_1', selection }))).status).toBe(500);
	});

	it('fails closed when the pseudonym cannot be derived', async () => {
		mockPseudonym.mockImplementation(() => {
			throw new Error('missing salt');
		});
		expect((await POST(event({ templateId: 'tpl_1', selection }))).status).toBe(500);
		expect(mockServerMutation).not.toHaveBeenCalled();
	});
});
