import { describe, expect, it } from 'vitest';
import {
	ISSUE_SHAPE_LIMITS,
	OTHER_CONDITION_ID,
	normalizeIssueShape,
	normalizeSendSelection,
	tallySendSelections,
	toPublicIssueShape
} from '../../../convex/lib/issueShape';

const raw = {
	ask: 'Vote no on the rezoning of the Alder Street lot.',
	digest: 'The council votes next month on rezoning a public lot for private parking.',
	evidence: [
		{ claim: 'The lot hosts a weekly market.', sourceNum: 1 },
		{ claim: 'Traffic counts doubled.', sourceNum: 9 }
	],
	questions: [
		{
			prompt: 'What matters most to you here?',
			multi: false,
			options: ['Losing the market', 'More traffic', 'Public land staying public']
		},
		{
			prompt: 'How does this reach you?',
			multi: true,
			options: ['I shop at the market', 'I live nearby']
		},
		{ prompt: 'A question with one option', multi: false, options: ['Only one'] }
	],
	conditions: ['the market keeps its space']
};

function shape() {
	const normalized = normalizeIssueShape(raw, [1, 2]);
	if (!normalized) throw new Error('fixture shape did not normalize');
	return normalized;
}

describe('normalizeIssueShape', () => {
	it('assigns stable ids and drops what the template does not back', () => {
		const result = shape();
		expect(result.questions.map((question) => question.id)).toEqual(['q1', 'q2']);
		expect(result.questions[0].options.map((option) => option.id)).toEqual(['q1a', 'q1b', 'q1c']);
		// Source 9 is not published with the template, so its claim is not evidence.
		expect(result.evidence).toEqual([
			{ id: 'e1', claim: 'The lot hosts a weekly market.', sourceNum: 1 }
		]);
		expect(result.conditions).toEqual([{ id: 'c1', label: 'the market keeps its space' }]);
	});

	it('refuses a shape with no usable question, ask or digest', () => {
		expect(normalizeIssueShape({ ...raw, questions: [] }, [1])).toBeNull();
		expect(normalizeIssueShape({ ...raw, ask: '' }, [1])).toBeNull();
		expect(normalizeIssueShape({ ...raw, digest: 7 }, [1])).toBeNull();
		expect(normalizeIssueShape(null, [1])).toBeNull();
	});

	it('keeps at most the reviewed number of questions and options', () => {
		const many = {
			...raw,
			questions: Array.from({ length: 9 }, (_, index) => ({
				prompt: `Question ${index}`,
				multi: false,
				options: Array.from({ length: 9 }, (_, option) => `Option ${option}`)
			}))
		};
		const result = normalizeIssueShape(many, [1]);
		expect(result?.questions.length).toBeLessThanOrEqual(ISSUE_SHAPE_LIMITS.questionsMax);
		for (const question of result?.questions ?? []) {
			expect(question.options.length).toBeLessThanOrEqual(ISSUE_SHAPE_LIMITS.optionsMax);
		}
	});

	it('is stable when run on its own output', () => {
		const once = shape();
		expect(normalizeIssueShape(once, [1, 2])).toEqual(once);
	});

	it('leaves the drafting brief out of the public form', () => {
		expect(toPublicIssueShape(shape())).not.toHaveProperty('digest');
	});
});

describe('normalizeSendSelection', () => {
	it('accepts ids the shape minted and orders them', () => {
		expect(
			normalizeSendSelection(shape(), {
				optionIds: ['q2b', 'q1a', 'q2a'],
				otherQuestionIds: [],
				stance: 'support'
			})
		).toEqual({
			optionIds: ['q1a', 'q2a', 'q2b'],
			otherQuestionIds: [],
			stance: 'support',
			conditionId: null
		});
	});

	it('refuses unknown ids and two answers to a single-choice question', () => {
		const base = { otherQuestionIds: [], stance: 'support' };
		expect(normalizeSendSelection(shape(), { ...base, optionIds: ['q9a'] })).toBeNull();
		expect(normalizeSendSelection(shape(), { ...base, optionIds: ['q1a', 'q1b'] })).toBeNull();
		expect(
			normalizeSendSelection(shape(), {
				optionIds: ['q1a'],
				otherQuestionIds: ['q1'],
				stance: 'support'
			})
		).toBeNull();
	});

	it('requires a condition exactly when the stance is conditional', () => {
		const base = { optionIds: ['q1a'], otherQuestionIds: [] };
		expect(normalizeSendSelection(shape(), { ...base, stance: 'conditional' })).toBeNull();
		expect(
			normalizeSendSelection(shape(), { ...base, stance: 'conditional', conditionId: 'c7' })
		).toBeNull();
		expect(
			normalizeSendSelection(shape(), { ...base, stance: 'oppose', conditionId: 'c1' })
		).toBeNull();
		expect(
			normalizeSendSelection(shape(), {
				...base,
				stance: 'conditional',
				conditionId: OTHER_CONDITION_ID
			})?.conditionId
		).toBe(OTHER_CONDITION_ID);
		expect(normalizeSendSelection(shape(), { ...base, stance: 'maybe' })).toBeNull();
	});
});

describe('tallySendSelections', () => {
	const pick = (optionId: string, stance: 'support' | 'oppose' = 'support') => ({
		optionIds: [optionId],
		stance,
		conditionId: null
	});

	it('publishes nothing below the sender floor', () => {
		const tallies = tallySendSelections(shape(), [pick('q1a'), pick('q1a'), pick('q1b')]);
		expect(tallies.total).toBeNull();
		expect(tallies.stance.support).toBeNull();
		expect(Object.values(tallies.options).every((value) => value === null)).toBe(true);
	});

	it('withholds small cells once the total is published', () => {
		const selections = [
			...Array.from({ length: 6 }, () => pick('q1a')),
			pick('q1b', 'oppose'),
			pick('q1b', 'oppose')
		];
		const tallies = tallySendSelections(shape(), selections);
		expect(tallies.total).toBe(8);
		expect(tallies.options.q1a).toBe(6);
		expect(tallies.options.q1b).toBeNull();
		expect(tallies.stance.support).toBe(6);
		expect(tallies.stance.oppose).toBeNull();
	});
});
