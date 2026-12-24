import { describe, expect, it } from 'vitest';
import { assembleSendDraft } from '$lib/core/agents/agents/send-composer';
import { SEND_TEXT_LIMITS, type IssueShape } from '$convex/lib/issueShape';

const shape: IssueShape = {
	version: 1,
	ask: 'Vote no.',
	digest: 'Brief.',
	evidence: [
		{ id: 'e1', claim: 'The lot hosts a weekly market.', sourceNum: 1 },
		{ id: 'e2', claim: 'Traffic doubled.', sourceNum: 2 }
	],
	questions: [],
	conditions: []
};
const sources = [
	{ num: 1, title: 'Market report', url: 'https://example.org/market' },
	{ num: 2, title: 'Traffic study', url: 'https://example.org/traffic' }
];

describe('assembleSendDraft', () => {
	it('links only the evidence the draft used', () => {
		const draft = assembleSendDraft({ shape, sources, ownWords: '' }, 'I oppose this.', ['e1']);
		expect(draft).toBe('I oppose this.\n\nSources:\nMarket report: https://example.org/market');
	});

	it("adds the sender's words when the model dropped or changed them", () => {
		const ownWords = 'My kids learned to ride bikes in that lot.';
		const kept = assembleSendDraft({ shape, sources, ownWords }, `I oppose this. ${ownWords}`, []);
		expect(kept).toBe(`I oppose this. ${ownWords}`);
		const dropped = assembleSendDraft({ shape, sources, ownWords }, 'I oppose this.', []);
		expect(dropped).toBe(`I oppose this.\n\n${ownWords}`);
	});

	it("cuts the model's text, never the sender's, and stays inside the cap", () => {
		const ownWords = 'These are my own words.';
		const draft = assembleSendDraft(
			{ shape, sources, ownWords },
			'x'.repeat(SEND_TEXT_LIMITS.draftChars + 500),
			['e1', 'e2']
		);
		expect(draft).not.toBeNull();
		expect(draft!.length).toBeLessThanOrEqual(SEND_TEXT_LIMITS.draftChars);
		expect(draft!.endsWith(ownWords)).toBe(true);
	});

	it('ends every letter with the issue link, even when the text is cut', () => {
		const issueUrl = 'https://commons.email/s/save-the-lot';
		const short = assembleSendDraft({ shape, sources, ownWords: '', issueUrl }, 'I oppose this.', [
			'e1'
		]);
		expect(short).toBe(
			`I oppose this.\n\nSources:\nMarket report: https://example.org/market\n\nThe issue: ${issueUrl}`
		);
		const long = assembleSendDraft(
			{ shape, sources, ownWords: 'Mine.', issueUrl },
			'x'.repeat(SEND_TEXT_LIMITS.draftChars + 500),
			['e1']
		);
		expect(long!.length).toBeLessThanOrEqual(SEND_TEXT_LIMITS.draftChars);
		expect(long!.endsWith(`Mine.\n\nThe issue: ${issueUrl}`)).toBe(true);
	});

	it('returns nothing for an empty body and ignores ids it does not know', () => {
		expect(assembleSendDraft({ shape, sources, ownWords: '' }, '  ', ['e1'])).toBeNull();
		expect(assembleSendDraft({ shape, sources, ownWords: '' }, 'Text.', ['e9', 4])).toBe('Text.');
		expect(assembleSendDraft({ shape, sources, ownWords: '' }, 'Text.', 'e1')).toBe('Text.');
	});
});
