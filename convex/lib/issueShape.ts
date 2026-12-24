/**
 * The shape of an issue a sender writes from.
 *
 * A published template carries one finished letter. An issue shape carries what
 * a sender needs to write their own: the ask, the evidence behind it, a short
 * brief for the drafting model, and a few questions whose answers decide what
 * that sender's message says.
 *
 * Everything here is language built-ins only, because three runtimes read it:
 * the Convex functions that store and tally, the SvelteKit server that
 * validates and drafts, and the page that renders the questions.
 *
 * Identifiers are assigned by `normalizeIssueShape`, never taken from the model
 * or a caller. A selection is therefore only ever a list of ids this module
 * minted, which is what makes it safe to store and count without storing any
 * text a sender typed.
 */

import { PUBLIC_COUNTER_K_FLOOR, kFloorCounter } from './publicAggregatePrivacy';

export const ISSUE_SHAPE_VERSION = 1;

export const ISSUE_SHAPE_LIMITS = Object.freeze({
	askChars: 280,
	digestChars: 1_600,
	evidenceMax: 6,
	evidenceClaimChars: 280,
	questionsMin: 1,
	questionsMax: 4,
	questionPromptChars: 160,
	optionsMin: 2,
	optionsMax: 5,
	optionLabelChars: 120,
	conditionsMax: 4,
	conditionLabelChars: 140
});

/** Bounds on the words a sender types. None of this text is ever stored. */
export const SEND_TEXT_LIMITS = Object.freeze({
	otherAnswerChars: 200,
	conditionChars: 200,
	ownWordsChars: 800,
	// The whole draft is moderated as one text before it reaches a mail app, so
	// it must fit the moderation boundary.
	draftChars: 2_000
});

export const SEND_STANCES = ['support', 'conditional', 'oppose'] as const;
export type SendStance = (typeof SEND_STANCES)[number];

/** The id a selection uses for "a condition of my own". */
export const OTHER_CONDITION_ID = 'other';

export type IssueEvidencePoint = {
	id: string;
	claim: string;
	/** `num` of the published source this claim rests on. */
	sourceNum: number;
};

export type IssueQuestionOption = { id: string; label: string };

export type IssueQuestion = {
	id: string;
	prompt: string;
	multi: boolean;
	options: IssueQuestionOption[];
};

export type IssueCondition = { id: string; label: string };

export type IssueShape = {
	version: typeof ISSUE_SHAPE_VERSION;
	ask: string;
	digest: string;
	evidence: IssueEvidencePoint[];
	questions: IssueQuestion[];
	conditions: IssueCondition[];
};

/** What the page needs. The digest is drafting context and stays on the server. */
export type PublicIssueShape = Omit<IssueShape, 'digest'>;

export function toPublicIssueShape(shape: IssueShape): PublicIssueShape {
	return {
		version: shape.version,
		ask: shape.ask,
		evidence: shape.evidence,
		questions: shape.questions,
		conditions: shape.conditions
	};
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/gu;

/** One line of display text: no control characters, collapsed whitespace. */
function cleanLine(value: unknown, maxChars: number): string | null {
	if (typeof value !== 'string') return null;
	const cleaned = value
		.normalize('NFC')
		.replace(CONTROL_CHARACTERS, '')
		.replace(/\s+/gu, ' ')
		.trim();
	if (cleaned.length === 0 || cleaned.length > maxChars) return null;
	return cleaned;
}

const OPTION_LETTERS = 'abcde';

/**
 * Accept a model's or a stored document's shape, or refuse it whole.
 *
 * `sourceNums` is the set of source numbers the published template carries. An
 * evidence point that cites anything else is dropped rather than repaired: a
 * claim with no published source behind it is not evidence.
 *
 * Returns `null` when what remains cannot drive the send flow (no ask, no
 * digest, or no usable question). Callers treat `null` as "this issue has no
 * shape" and fall back to the letter.
 */
export function normalizeIssueShape(
	raw: unknown,
	sourceNums: readonly number[]
): IssueShape | null {
	if (!isRecord(raw)) return null;
	const limits = ISSUE_SHAPE_LIMITS;

	const ask = cleanLine(raw.ask, limits.askChars);
	const digest = cleanLine(raw.digest, limits.digestChars);
	if (!ask || !digest) return null;

	const allowedSources = new Set(sourceNums);
	const evidence: IssueEvidencePoint[] = [];
	if (Array.isArray(raw.evidence)) {
		for (const entry of raw.evidence) {
			if (evidence.length >= limits.evidenceMax) break;
			if (!isRecord(entry)) continue;
			const claim = cleanLine(entry.claim, limits.evidenceClaimChars);
			const sourceNum = entry.sourceNum;
			if (!claim || typeof sourceNum !== 'number' || !allowedSources.has(sourceNum)) continue;
			evidence.push({ id: `e${evidence.length + 1}`, claim, sourceNum });
		}
	}

	const questions: IssueQuestion[] = [];
	if (Array.isArray(raw.questions)) {
		for (const entry of raw.questions) {
			if (questions.length >= limits.questionsMax) break;
			if (!isRecord(entry) || !Array.isArray(entry.options)) continue;
			const prompt = cleanLine(entry.prompt, limits.questionPromptChars);
			if (!prompt) continue;
			const questionId = `q${questions.length + 1}`;
			const options: IssueQuestionOption[] = [];
			const seen = new Set<string>();
			for (const option of entry.options) {
				if (options.length >= limits.optionsMax) break;
				const label = cleanLine(isRecord(option) ? option.label : option, limits.optionLabelChars);
				if (!label) continue;
				const key = label.toLowerCase();
				if (seen.has(key)) continue;
				seen.add(key);
				options.push({ id: `${questionId}${OPTION_LETTERS[options.length]}`, label });
			}
			if (options.length < limits.optionsMin) continue;
			questions.push({ id: questionId, prompt, multi: entry.multi === true, options });
		}
	}
	if (questions.length < limits.questionsMin) return null;

	const conditions: IssueCondition[] = [];
	if (Array.isArray(raw.conditions)) {
		const seen = new Set<string>();
		for (const entry of raw.conditions) {
			if (conditions.length >= limits.conditionsMax) break;
			const label = cleanLine(isRecord(entry) ? entry.label : entry, limits.conditionLabelChars);
			if (!label) continue;
			const key = label.toLowerCase();
			if (seen.has(key)) continue;
			seen.add(key);
			conditions.push({ id: `c${conditions.length + 1}`, label });
		}
	}

	return { version: ISSUE_SHAPE_VERSION, ask, digest, evidence, questions, conditions };
}

/**
 * What one sender chose, as ids only.
 *
 * `otherQuestionIds` records THAT a sender answered a question in their own
 * words, never the words. `conditionId` is one of the shape's conditions or
 * `OTHER_CONDITION_ID`, and is present exactly when the stance is conditional.
 */
export type SendSelection = {
	optionIds: string[];
	otherQuestionIds: string[];
	stance: SendStance;
	conditionId: string | null;
};

function uniqueStrings(value: unknown, max: number): string[] | null {
	if (!Array.isArray(value) || value.length > max) return null;
	const result: string[] = [];
	for (const entry of value) {
		if (typeof entry !== 'string' || entry.length === 0 || entry.length > 16) return null;
		if (!result.includes(entry)) result.push(entry);
	}
	return result;
}

/**
 * Validate a caller's selection against the shape it claims to answer.
 *
 * Refuses the whole selection on any id the shape did not mint, on more than
 * one option for a single-choice question, and on a condition that does not
 * match the stance. A question may be left unanswered: the flow never forces a
 * sender to pick a reason that is not theirs.
 */
export function normalizeSendSelection(
	shape: Pick<IssueShape, 'questions' | 'conditions'>,
	raw: unknown
): SendSelection | null {
	if (!isRecord(raw)) return null;
	const maxOptions = ISSUE_SHAPE_LIMITS.questionsMax * ISSUE_SHAPE_LIMITS.optionsMax;
	const optionIds = uniqueStrings(raw.optionIds, maxOptions);
	const otherQuestionIds = uniqueStrings(raw.otherQuestionIds, ISSUE_SHAPE_LIMITS.questionsMax);
	if (!optionIds || !otherQuestionIds) return null;

	const questionByOption = new Map<string, IssueQuestion>();
	for (const question of shape.questions) {
		for (const option of question.options) questionByOption.set(option.id, question);
	}
	const chosenPerQuestion = new Map<string, number>();
	for (const optionId of optionIds) {
		const question = questionByOption.get(optionId);
		if (!question) return null;
		const count = (chosenPerQuestion.get(question.id) ?? 0) + 1;
		if (!question.multi && count > 1) return null;
		chosenPerQuestion.set(question.id, count);
	}
	for (const questionId of otherQuestionIds) {
		const question = shape.questions.find((candidate) => candidate.id === questionId);
		if (!question) return null;
		// "Other" on a single-choice question replaces the listed options.
		if (!question.multi && chosenPerQuestion.has(questionId)) return null;
	}

	const stance = raw.stance;
	if (typeof stance !== 'string' || !(SEND_STANCES as readonly string[]).includes(stance)) {
		return null;
	}

	let conditionId: string | null = null;
	if (stance === 'conditional') {
		const candidate = raw.conditionId;
		if (
			typeof candidate !== 'string' ||
			(candidate !== OTHER_CONDITION_ID &&
				!shape.conditions.some((condition) => condition.id === candidate))
		) {
			return null;
		}
		conditionId = candidate;
	} else if (raw.conditionId !== null && raw.conditionId !== undefined) {
		return null;
	}

	// Stable order so two identical selections store identical rows.
	const order = new Map<string, number>();
	let position = 0;
	for (const question of shape.questions) {
		for (const option of question.options) order.set(option.id, position++);
	}
	optionIds.sort((left, right) => (order.get(left) ?? 0) - (order.get(right) ?? 0));
	otherQuestionIds.sort();

	return { optionIds, otherQuestionIds, stance: stance as SendStance, conditionId };
}

export type SendShapeTallies = {
	/** Senders counted. `null` below the publication floor. */
	total: number | null;
	stance: Record<SendStance, number | null>;
	/** Per option id and per condition id (including `other`). */
	options: Record<string, number | null>;
	conditions: Record<string, number | null>;
};

/**
 * Count selections for display.
 *
 * Nothing is published until the issue has `PUBLIC_COUNTER_K_FLOOR` senders,
 * and each individual count is floored the same way, so a small cohort's
 * choices are never shown.
 */
export function tallySendSelections(
	shape: Pick<IssueShape, 'questions' | 'conditions'>,
	selections: readonly Pick<SendSelection, 'optionIds' | 'stance' | 'conditionId'>[]
): SendShapeTallies {
	const stanceCounts: Record<SendStance, number> = { support: 0, conditional: 0, oppose: 0 };
	const optionCounts = new Map<string, number>();
	const conditionCounts = new Map<string, number>();
	for (const question of shape.questions) {
		for (const option of question.options) optionCounts.set(option.id, 0);
	}
	for (const condition of shape.conditions) conditionCounts.set(condition.id, 0);
	conditionCounts.set(OTHER_CONDITION_ID, 0);

	for (const selection of selections) {
		if (selection.stance in stanceCounts) stanceCounts[selection.stance] += 1;
		for (const optionId of selection.optionIds) {
			const current = optionCounts.get(optionId);
			if (current !== undefined) optionCounts.set(optionId, current + 1);
		}
		if (selection.conditionId !== null) {
			const current = conditionCounts.get(selection.conditionId);
			if (current !== undefined) conditionCounts.set(selection.conditionId, current + 1);
		}
	}

	const published = selections.length >= PUBLIC_COUNTER_K_FLOOR;
	const floor = (count: number): number | null => (published ? kFloorCounter(count) : null);
	return {
		total: published ? selections.length : null,
		stance: {
			support: floor(stanceCounts.support),
			conditional: floor(stanceCounts.conditional),
			oppose: floor(stanceCounts.oppose)
		},
		options: Object.fromEntries([...optionCounts].map(([id, count]) => [id, floor(count)])),
		conditions: Object.fromEntries([...conditionCounts].map(([id, count]) => [id, floor(count)]))
	};
}
