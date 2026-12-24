<script lang="ts">
	/**
	 * The sender's side of an issue: a few questions answered by tapping, a
	 * stance, optional words of their own, and then a draft that is theirs to
	 * edit. Every tap is a complete answer; every question also takes free text.
	 *
	 * `draft` is the exact text that will be sent. `selection` is what produced
	 * it, as ids, for the page to record once the sender confirms they sent.
	 */
	import { onMount } from 'svelte';
	import {
		OTHER_CONDITION_ID,
		SEND_TEXT_LIMITS,
		type PublicIssueShape,
		type SendSelection,
		type SendShapeTallies,
		type SendStance
	} from '$convex/lib/issueShape';

	let {
		shape,
		sources = [],
		slug,
		tallies = null,
		senderName = '',
		signedIn = true,
		onSignIn,
		draft = $bindable(''),
		// Written here for the page to read through the binding.
		// eslint-disable-next-line no-useless-assignment
		selection = $bindable(),
		onReady
	}: {
		shape: PublicIssueShape;
		sources?: { num: number; title: string; url: string }[];
		slug: string;
		tallies?: SendShapeTallies | null;
		senderName?: string;
		/** A guest can answer; a draft needs an account. */
		signedIn?: boolean;
		onSignIn?: () => void;
		draft?: string;
		selection?: SendSelection | null;
		onReady?: () => void;
	} = $props();

	let chosen = $state<Record<string, string[]>>({});
	let otherOpen = $state<Record<string, boolean>>({});
	let otherText = $state<Record<string, string>>({});
	let stance = $state<SendStance | null>(null);
	let conditionId = $state<string | null>(null);
	let conditionText = $state('');
	let ownWords = $state('');
	let composing = $state(false);
	let composeError = $state<string | null>(null);

	// Answers survive the sign-in round trip. They stay in this browser tab's
	// session storage and are never sent anywhere but the draft request.
	const storageKey = $derived(`issue-send:${slug}`);
	let restored = $state(false);

	onMount(() => {
		try {
			const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null');
			if (saved && typeof saved === 'object') {
				const optionIdSet = new Set(
					shape.questions.flatMap((question) => question.options.map((option) => option.id))
				);
				for (const question of shape.questions) {
					const ids = Array.isArray(saved.chosen?.[question.id]) ? saved.chosen[question.id] : [];
					chosen[question.id] = ids.filter((id: unknown) => optionIdSet.has(id as string));
					otherOpen[question.id] = saved.otherOpen?.[question.id] === true;
					const text = saved.otherText?.[question.id];
					otherText[question.id] =
						typeof text === 'string' ? text.slice(0, SEND_TEXT_LIMITS.otherAnswerChars) : '';
				}
				if (stanceChoices.some((choice) => choice.value === saved.stance)) stance = saved.stance;
				if (
					stance === 'conditional' &&
					(saved.conditionId === OTHER_CONDITION_ID ||
						shape.conditions.some((condition) => condition.id === saved.conditionId))
				) {
					conditionId = saved.conditionId;
				}
				if (typeof saved.conditionText === 'string') {
					conditionText = saved.conditionText.slice(0, SEND_TEXT_LIMITS.conditionChars);
				}
				if (typeof saved.ownWords === 'string') {
					ownWords = saved.ownWords.slice(0, SEND_TEXT_LIMITS.ownWordsChars);
				}
			}
		} catch {
			// Unreadable or unavailable storage: start from empty answers.
		}
		restored = true;
	});

	$effect(() => {
		const snapshot = JSON.stringify({
			chosen,
			otherOpen,
			otherText,
			stance,
			conditionId,
			conditionText,
			ownWords
		});
		if (!restored) return;
		try {
			sessionStorage.setItem(storageKey, snapshot);
		} catch {
			// Storage is a convenience; the flow works without it.
		}
	});

	const stanceChoices: { value: SendStance; label: string }[] = [
		{ value: 'support', label: 'I support this' },
		{ value: 'conditional', label: 'I support this, on a condition' },
		{ value: 'oppose', label: 'I oppose this' }
	];

	const sourceByNum = $derived(new Map(sources.map((source) => [source.num, source])));

	function isChosen(questionId: string, optionId: string): boolean {
		return chosen[questionId]?.includes(optionId) ?? false;
	}

	function toggleOption(questionId: string, optionId: string, multi: boolean) {
		const current = chosen[questionId] ?? [];
		if (current.includes(optionId)) {
			chosen[questionId] = current.filter((id) => id !== optionId);
			return;
		}
		if (multi) {
			chosen[questionId] = [...current, optionId];
		} else {
			chosen[questionId] = [optionId];
			otherOpen[questionId] = false;
		}
	}

	function toggleOther(questionId: string, multi: boolean) {
		const next = !otherOpen[questionId];
		otherOpen[questionId] = next;
		if (next && !multi) chosen[questionId] = [];
	}

	function chooseStance(value: SendStance) {
		stance = value;
		if (value !== 'conditional') {
			conditionId = null;
		} else if (shape.conditions.length === 0) {
			conditionId = OTHER_CONDITION_ID;
		}
	}

	const otherQuestionIds = $derived(
		shape.questions
			.filter((question) => otherOpen[question.id] && (otherText[question.id] ?? '').trim())
			.map((question) => question.id)
	);
	const optionIds = $derived(shape.questions.flatMap((question) => chosen[question.id] ?? []));
	const conditionComplete = $derived(
		stance !== 'conditional' ||
			(conditionId !== null && (conditionId !== OTHER_CONDITION_ID || conditionText.trim() !== ''))
	);
	const hasSomething = $derived(
		optionIds.length > 0 || otherQuestionIds.length > 0 || ownWords.trim() !== ''
	);
	const canCompose = $derived(stance !== null && conditionComplete && hasSomething && !composing);

	const missing = $derived(
		stance === null
			? 'Say where you stand to continue.'
			: !conditionComplete
				? 'Say what your condition is.'
				: !hasSomething
					? 'Answer a question or add your own words.'
					: null
	);

	function count(value: number | null | undefined): string | null {
		return typeof value === 'number' ? `${value}` : null;
	}

	async function compose() {
		if (!canCompose || stance === null) return;
		if (!signedIn) {
			onSignIn?.();
			return;
		}
		composing = true;
		composeError = null;
		const requested = {
			optionIds,
			otherQuestionIds,
			stance,
			conditionId: stance === 'conditional' ? conditionId : null
		};
		try {
			const response = await fetch('/api/templates/issue/compose-send', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					slug,
					selection: requested,
					otherAnswers: Object.fromEntries(
						otherQuestionIds.map((id) => [id, (otherText[id] ?? '').trim()])
					),
					conditionText: conditionId === OTHER_CONDITION_ID ? conditionText.trim() : '',
					ownWords: ownWords.trim()
				})
			});
			const result = (await response.json().catch(() => null)) as {
				draft?: unknown;
				selection?: SendSelection;
				error?: unknown;
			} | null;
			if (!response.ok || typeof result?.draft !== 'string') {
				composeError =
					typeof result?.error === 'string'
						? result.error
						: 'A draft could not be written right now. Try again in a moment.';
				return;
			}
			// The draft ends with a link to the issue. The sender's name goes above it.
			const name = senderName.trim();
			const linkAt = result.draft.lastIndexOf('\n\nThe issue: ');
			const signed = !name
				? result.draft
				: linkAt === -1
					? `${result.draft}\n\n${name}`
					: `${result.draft.slice(0, linkAt)}\n\n${name}${result.draft.slice(linkAt)}`;
			draft = signed.length <= SEND_TEXT_LIMITS.draftChars ? signed : result.draft;
			selection = result.selection ?? requested;
		} catch {
			composeError = 'A draft could not be written right now. Try again in a moment.';
		} finally {
			composing = false;
		}
	}
</script>

<section class="rounded-md border border-slate-200 bg-white" aria-labelledby="issue-send-heading">
	<div class="border-b border-slate-200 px-5 py-4">
		<p class="text-xs font-medium tracking-wide text-slate-500 uppercase">The ask</p>
		<h2 id="issue-send-heading" class="mt-1 text-lg leading-snug font-semibold text-slate-900">
			{shape.ask}
		</h2>
		{#if shape.evidence.length > 0}
			<details class="mt-3 text-sm text-slate-700">
				<summary class="cursor-pointer text-slate-600 select-none">
					What this rests on ({shape.evidence.length})
				</summary>
				<ul class="mt-2 space-y-2">
					{#each shape.evidence as point (point.id)}
						{@const source = sourceByNum.get(point.sourceNum)}
						<li>
							{point.claim}
							{#if source}
								<!-- eslint-disable svelte/no-navigation-without-resolve -- external source link -->
								<a
									href={source.url}
									target="_blank"
									rel="noopener noreferrer nofollow"
									class="text-participation-primary-700 underline">{source.title}</a
								>
								<!-- eslint-enable svelte/no-navigation-without-resolve -->
							{/if}
						</li>
					{/each}
				</ul>
			</details>
		{/if}
	</div>

	<div class="space-y-6 px-5 py-5">
		<p class="text-sm text-slate-600">
			Your message is written from your answers, so it says what you think. Skip any question that
			isn't yours to answer.
		</p>

		{#each shape.questions as question (question.id)}
			<fieldset>
				<legend class="text-sm font-semibold text-slate-900">
					{question.prompt}
					{#if question.multi}
						<span class="font-normal text-slate-500">Pick any that apply.</span>
					{/if}
				</legend>
				<div class="mt-2 flex flex-col gap-2">
					{#each question.options as option (option.id)}
						{@const active = isChosen(question.id, option.id)}
						{@const chose = count(tallies?.options[option.id])}
						<button
							type="button"
							aria-pressed={active}
							onclick={() => toggleOption(question.id, option.id, question.multi)}
							class="flex min-h-[44px] items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-left text-sm transition-colors {active
								? 'border-participation-primary-600 bg-participation-primary-50 text-slate-900'
								: 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'}"
						>
							<span>{option.label}</span>
							{#if chose}
								<span class="shrink-0 font-mono text-xs text-slate-500 tabular-nums">{chose}</span>
							{/if}
						</button>
					{/each}
					<button
						type="button"
						aria-pressed={otherOpen[question.id] ?? false}
						onclick={() => toggleOther(question.id, question.multi)}
						class="flex min-h-[44px] items-center rounded-lg border border-dashed px-4 py-2.5 text-left text-sm transition-colors {otherOpen[
							question.id
						]
							? 'border-participation-primary-600 text-slate-900'
							: 'border-slate-300 text-slate-600 hover:border-slate-400'}"
					>
						Something else
					</button>
					{#if otherOpen[question.id]}
						<input
							type="text"
							bind:value={otherText[question.id]}
							maxlength={SEND_TEXT_LIMITS.otherAnswerChars}
							aria-label="Your own answer to: {question.prompt}"
							placeholder="In your own words"
							class="rounded-lg border border-slate-300 px-4 py-2.5 text-sm text-slate-900"
						/>
					{/if}
				</div>
			</fieldset>
		{/each}

		<fieldset>
			<legend class="text-sm font-semibold text-slate-900">Where do you stand on the ask?</legend>
			<div class="mt-2 flex flex-col gap-2">
				{#each stanceChoices as choice (choice.value)}
					{@const chose = count(tallies?.stance[choice.value])}
					<button
						type="button"
						aria-pressed={stance === choice.value}
						onclick={() => chooseStance(choice.value)}
						class="flex min-h-[44px] items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-left text-sm transition-colors {stance ===
						choice.value
							? 'border-participation-primary-600 bg-participation-primary-50 text-slate-900'
							: 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'}"
					>
						<span>{choice.label}</span>
						{#if chose}
							<span class="shrink-0 font-mono text-xs text-slate-500 tabular-nums">{chose}</span>
						{/if}
					</button>
				{/each}
			</div>

			{#if stance === 'conditional'}
				<div class="mt-3 flex flex-col gap-2 border-l-2 border-slate-200 pl-4">
					<p class="text-sm text-slate-700">I support this only if…</p>
					{#each shape.conditions as condition (condition.id)}
						<button
							type="button"
							aria-pressed={conditionId === condition.id}
							onclick={() => (conditionId = condition.id)}
							class="min-h-[44px] rounded-lg border px-4 py-2.5 text-left text-sm transition-colors {conditionId ===
							condition.id
								? 'border-participation-primary-600 bg-participation-primary-50 text-slate-900'
								: 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'}"
						>
							{condition.label}
						</button>
					{/each}
					{#if shape.conditions.length > 0}
						<button
							type="button"
							aria-pressed={conditionId === OTHER_CONDITION_ID}
							onclick={() => (conditionId = OTHER_CONDITION_ID)}
							class="min-h-[44px] rounded-lg border border-dashed px-4 py-2.5 text-left text-sm transition-colors {conditionId ===
							OTHER_CONDITION_ID
								? 'border-participation-primary-600 text-slate-900'
								: 'border-slate-300 text-slate-600 hover:border-slate-400'}"
						>
							A different condition
						</button>
					{/if}
					{#if conditionId === OTHER_CONDITION_ID}
						<input
							type="text"
							bind:value={conditionText}
							maxlength={SEND_TEXT_LIMITS.conditionChars}
							aria-label="Your condition"
							placeholder="Your condition"
							class="rounded-lg border border-slate-300 px-4 py-2.5 text-sm text-slate-900"
						/>
					{/if}
				</div>
			{/if}
		</fieldset>

		<div>
			<label for="issue-own-words" class="text-sm font-semibold text-slate-900">
				Anything to add in your own words?
				<span class="font-normal text-slate-500">Optional. Used exactly as you write it.</span>
			</label>
			<textarea
				id="issue-own-words"
				bind:value={ownWords}
				maxlength={SEND_TEXT_LIMITS.ownWordsChars}
				rows="3"
				class="mt-2 w-full rounded-lg border border-slate-300 px-4 py-2.5 text-sm text-slate-900"
			></textarea>
		</div>

		<div>
			<button
				type="button"
				onclick={compose}
				disabled={!canCompose}
				class="bg-participation-primary-600 hover:bg-participation-primary-700 flex min-h-[44px] w-full items-center justify-center rounded-lg px-5 py-2.5 text-sm font-medium text-white transition-colors disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
			>
				{composing
					? 'Writing…'
					: !signedIn
						? 'Sign in to write my letter'
						: draft
							? 'Rewrite from my answers'
							: 'Write my draft'}
			</button>
			{#if missing && !composing}
				<p class="mt-2 text-xs text-slate-500">{missing}</p>
			{/if}
			{#if composeError}
				<p role="alert" class="mt-2 text-sm text-red-700">{composeError}</p>
			{/if}
		</div>

		{#if draft}
			<div class="border-t border-slate-200 pt-5">
				<label for="issue-draft" class="text-sm font-semibold text-slate-900">
					Your message
					<span class="font-normal text-slate-500">
						Edit anything. This is exactly what will be sent, from your own email.
					</span>
				</label>
				<textarea
					id="issue-draft"
					bind:value={draft}
					maxlength={SEND_TEXT_LIMITS.draftChars}
					rows="12"
					class="mt-2 w-full rounded-lg border border-slate-300 px-4 py-3 text-sm leading-relaxed text-slate-900"
				></textarea>
				<div class="mt-2 flex items-center justify-between gap-3">
					<span class="font-mono text-xs text-slate-500 tabular-nums">
						{draft.length}/{SEND_TEXT_LIMITS.draftChars}
					</span>
					{#if onReady}
						<button
							type="button"
							onclick={onReady}
							class="text-participation-primary-700 min-h-[44px] text-sm font-medium underline"
						>
							Choose who receives it
						</button>
					{/if}
				</div>
			</div>
		{/if}
	</div>
</section>
