<script lang="ts">
	import { page } from '$app/stores';
	import { onMount as _onMount, tick } from 'svelte';
	import { Users, Eye } from '@lucide/svelte';
	import TemplatePreview from '$lib/components/template-browser/TemplatePreview.svelte';
	import IssueSendFlow from '$lib/components/issue/IssueSendFlow.svelte';
	import type { SendSelection } from '$convex/lib/issueShape';
	import Badge from '$lib/components/ui/Badge.svelte';
	import Button from '$lib/components/ui/Button.svelte';
	import VerificationBadge from '$lib/components/ui/VerificationBadge.svelte';
	import { modalActions, modalSystem } from '$lib/stores/modalSystem.svelte';
	import { guestState } from '$lib/stores/guestState.svelte';
	import {
		analyzeEmailFlow,
		assembleMailto,
		type MailtoAssembly
	} from '$lib/services/emailService';
	import { resolveTemplate } from '$lib/utils/templateResolver';
	import {
		isCurrent,
		moderatePersonalConnection,
		SENDER_TEXT_CHANGED_REASON
	} from '$lib/utils/personal-connection';
	import {
		buildDoNotContactZone,
		describeDoNotContactFailure
	} from '$lib/utils/do-not-contact-links';
	import { absent } from '$lib/core/fact';
	import { laneCarriesSenderText, SENDER_TEXT_NOT_CARRIED_REASON } from '$lib/services/send-lane';
	import {
		trackTemplateView,
		trackDeliveryAttempt,
		trackTemplateShare,
		trackBaseRateRelation
	} from '$lib/core/analytics/client';
	import ShareButton from '$lib/components/ui/ShareButton.svelte';
	// Proof footer lives inline in message preview (PreviewContent.svelte)
	import DebateSurface from '$lib/components/debate/DebateSurface.svelte';
	import DebateSignal from '$lib/components/debate/DebateSignal.svelte';
	import MobileDebateBanner from '$lib/components/debate/MobileDebateBanner.svelte';
	import type { DebateData } from '$lib/stores/debateState.svelte';
	import StanceRegistration from '$lib/components/action/StanceRegistration.svelte';
	import PowerLandscape from '$lib/components/action/PowerLandscape.svelte';
	import CredibilityLadder from '$lib/components/auth/CredibilityLadder.svelte';
	import SendConfirmation from '$lib/components/action/SendConfirmation.svelte';
	import { positionState } from '$lib/stores/positionState.svelte';
	import type { EngagementData } from '$lib/types/engagement';
	import {
		mergeLandscape,
		slugify,
		type LandscapeMember,
		type DistrictOfficialInput
	} from '$lib/utils/landscapeMerge';
	import type { RecipientConfig } from '$lib/types/template';
	import { generateShareMessage } from '$lib/utils/share-messages';
	import { getJurisdictionLabels } from '$lib/core/locale/jurisdiction';

	import { spring } from 'svelte/motion';

	const labels = getJurisdictionLabels();
	import { browser } from '$app/environment';
	import { invalidateAll } from '$app/navigation';
	import type { PageData } from './$types';
	import type { Template as TemplateType } from '$lib/types/template';
	import { FEATURES } from '$lib/config/features';
	import { decryptedUser } from '$lib/stores/decryptedUser.svelte';
	import { topicHue } from '$lib/utils/topic-hue';
	import { persistAddressCompletion } from '$lib/core/identity/address-completion-persistence';
	import { persistGroundVaultForAddress } from '$lib/core/identity/ground-vault-persistence';
	import { buildAttestation, type VerificationMethod } from '$lib/core/identity/tier-display';
	import type { ClientCellProofResult } from '$lib/core/shadow-atlas/browser-client';

	let { data }: { data: PageData } = $props();

	// Simple modal state
	let _isUpdatingAddress = $state(false);

	// ActionBar state
	let personalConnectionValue = $state('');

	// Issue-rooted sends: every sender, the author included, writes their own
	// letter from the issue. A guest answers first and signs in to get a draft.
	// `issueSelection` is what produced the draft, as ids.
	const issueFlow = $derived(FEATURES.ISSUE_SENDS && !!data.issue);
	let issueDraft = $state('');
	let issueSelection = $state<SendSelection | null>(null);
	const ISSUE_DRAFT_REQUIRED_REASON =
		'Answer the questions above and write your draft first. Nothing was sent.';
	/** The text this sender is about to send: their draft, or their added words. */
	function senderText(): string {
		return issueFlow ? issueDraft : personalConnectionValue;
	}
	let actionProgress = $state(spring(0));

	// Template modal reference

	const template: TemplateType = $derived(data.template as unknown as TemplateType);
	const hue = $derived(topicHue(template?.domain ?? '', template?.topics, template?.domainHue));

	// ?via= is a coarse, non-identifying share-channel tag (allowlist only).
	// Never carries PII; anything off-allowlist collapses to 'direct-link'.
	const source = $derived.by((): 'social-link' | 'direct-link' | 'share' => {
		try {
			const via = $page.url?.searchParams?.get('via');
			if (via === 'share') return 'share';
			if (via === 'social') return 'social-link';
			return 'direct-link';
		} catch {
			return 'direct-link';
		}
	});
	// Outbound share link is canonicalized to `?via=share` over a clean base —
	// inbound query params (which could carry PII) are stripped before sharing.
	const shareUrl = $derived.by(() => {
		try {
			const u = $page.url;
			if (!u) return '';
			return `${u.origin}${u.pathname}?via=share`;
		} catch {
			return '';
		}
	});

	// Description with route-confirmation proof for Open Graph.
	const socialProofDescription = $derived(
		(() => {
			const confirmed = template.send_count || 0;
			if (confirmed > 1000) {
				return `Join ${confirmed.toLocaleString()}+ readers confirming routes. ${template.description}`;
			} else if (confirmed > 100) {
				return `${confirmed.toLocaleString()} readers have confirmed routes. ${template.description}`;
			}
			return template.description;
		})()
	);

	// Check if user has complete address for congressional templates
	// Note: Address fields removed from User model per CYPHERPUNK-ARCHITECTURE.md
	// For logged-in users, trust_tier >= 2 is the canonical signal (set by verify-address).
	// _addressSubmitted bridges the gap between submit and invalidateAll() completing.
	let _addressSubmitted = $state(false);
	const hasCompleteAddress = $derived(
		_addressSubmitted || guestState.state?.address || (data.user?.trust_tier ?? 0) >= 2
	);
	const isCongressional = $derived(
		FEATURES.CONGRESSIONAL &&
			(template.deliveryMethod === 'cwc' ||
				!!(data as unknown as PowerLandscapeData).recipientConfig?.cwcRouting)
	);
	const addressRequired = $derived(
		FEATURES.ADDRESS_SPECIFICITY === 'district' &&
			isCongressional &&
			!hasCompleteAddress &&
			(data.user?.trust_tier ?? 0) < 2
	);

	// Debate resolution signal for message preview banner
	const debateResolution = $derived(
		FEATURES.DEBATE &&
			data.debate &&
			(data.debate as DebateData).status === 'resolved' &&
			(data.debate as DebateData).winningStance
			? {
					winningStance: (data.debate as DebateData).winningStance as string,
					participants: (data.debate as DebateData).uniqueParticipants
				}
			: null
	);

	_onMount(() => {
		// Clean up OAuth redirect hash fragment from Facebook
		if (browser && window.location.hash === '#_=_') {
			history.replaceState(null, '', window.location.pathname + window.location.search);
		}

		// Track template view (aggregated, no source tracking - that's surveillance)
		trackTemplateView(template.id);

		// Coarse base-rate relation (same/diff/unknown) compared server-side inside
		// Convex — no district code leaves the server, and the event carries no
		// template_id/session/geo. The relation is district-derived (an author's own
		// view always resolves to 'same'), so it's coarse signal, not "anonymous".
		// Fire once on mount when the server resolved a relation.
		if (data.baseRateRelation) {
			trackBaseRateRelation(data.baseRateRelation);
		}

		// Store template context for guest users
		if (!data.user) {
			const safeSlug = (template.slug ?? template.id) as string;
			guestState.setTemplate(safeSlug, template.title, source);
			return;
		}

		// Clean up OAuth completion cookie if present — user lands on the page
		// and chooses who to write to via the Power Landscape, no auto-send
		const oauthCompletion = getOAuthCompletionCookie();
		if (oauthCompletion) {
			clearOAuthCompletionCookie();
		}
	});

	/**
	 * Get OAuth completion cookie if it exists
	 * This cookie is set by oauth-callback-handler after successful auth
	 */
	function getOAuthCompletionCookie(): {
		provider: string;
		returnTo: string;
		completed: boolean;
		timestamp: number;
	} | null {
		if (!browser) return null;

		const cookie = document.cookie.split('; ').find((row) => row.startsWith('oauth_completion='));

		if (!cookie) return null;

		try {
			const value = decodeURIComponent(cookie.split('=')[1]);
			return JSON.parse(value);
		} catch (error) {
			console.error('[Template Page] Failed to parse oauth_completion cookie:', error);
			return null;
		}
	}

	/**
	 * Clear OAuth completion cookie after use
	 */
	function clearOAuthCompletionCookie(): void {
		if (!browser) return;
		document.cookie = 'oauth_completion=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
	}

	interface AddressModalDetail {
		address: string;
		streetAddress?: string;
		city?: string;
		state?: string;
		zip?: string;
		representatives?: unknown;
		districtCommitment?: string;
		commitmentSlotCount?: number;
		coordinates?: { lat: number; lng: number } | null;
		cellProof?: ClientCellProofResult | null;
		[key: string]: unknown;
	}

	function normalizeAddressDistrict(
		rawDistrict: string | null | undefined,
		state: string
	): string | null {
		if (!rawDistrict) return null;
		const district = rawDistrict.toUpperCase();
		if (/^[A-Z]{2}-(\d{1,2}|AL)$/.test(district)) {
			const [prefix, suffix] = district.split('-');
			return `${prefix}-${suffix === 'AL' ? 'AL' : suffix.padStart(2, '0')}`;
		}
		if (/^\d{1,2}$/.test(district)) return `${state}-${district.padStart(2, '0')}`;
		if (district === 'AL') return `${state}-AL`;
		return null;
	}

	function houseDistrictFromDetail(detail: AddressModalDetail): string | null {
		if (!Array.isArray(detail.representatives)) return null;
		const state = typeof detail.state === 'string' ? detail.state.trim().toUpperCase() : '';
		for (const representative of detail.representatives) {
			if (!representative || typeof representative !== 'object') continue;
			const record = representative as Record<string, unknown>;
			const chamber = typeof record.chamber === 'string' ? record.chamber.toLowerCase() : '';
			const title = typeof record.title === 'string' ? record.title.toLowerCase() : '';
			const isHouse =
				chamber === 'house' ||
				(title.length > 0 && !title.includes('senator') && !title.includes('senate'));
			if (!isHouse) continue;
			const district = normalizeAddressDistrict(
				typeof record.district === 'string' ? record.district : null,
				state
			);
			if (district) return district;
		}
		return null;
	}

	function addressFromDetail(
		detail: AddressModalDetail,
		districtOverride?: string | null
	): { street: string; city: string; state: string; zip: string; district?: string } | null {
		const street = detail.streetAddress?.trim();
		const city = detail.city?.trim();
		const state = detail.state?.trim().toUpperCase();
		const zip = detail.zip?.trim();
		if (!street || !city || !state || !zip) return null;
		const district =
			normalizeAddressDistrict(districtOverride, state) ?? houseDistrictFromDetail(detail);
		return {
			street,
			city,
			state,
			zip,
			...(district ? { district } : {})
		};
	}

	async function persistAttestedGround(
		userId: string,
		detail: AddressModalDetail,
		verifyResult: { ground?: { source?: string | null } } | null,
		districtOverride?: string | null
	) {
		const address = addressFromDetail(detail, districtOverride);
		if (!address) return;
		const persisted = await persistGroundVaultForAddress({
			userId,
			address,
			ground: verifyResult?.ground ?? {},
			verificationMethod: verifyResult?.ground?.source ?? 'civic_api',
			coordinates: detail.coordinates,
			cellProof: detail.cellProof,
			migrationSource: 'address-modal'
		});
		if (!persisted) throw new Error('GROUND_VAULT_NOT_PERSISTED');
		await persistAddressCompletion(userId, detail, districtOverride);
	}

	function showGroundPersistenceFailure(_cause?: unknown) {
		console.error('[TemplateFlow] encrypted ground persistence failed');
		if (browser) {
			window.alert(
				'Address verification could not finish because encrypted ground was not saved. Re-enter your address before sending.'
			);
		}
	}

	function handlePostAuthFlow() {
		const trustTier = data.user?.trust_tier ?? 0;

		// CWC templates: TemplateModal handles tier-based routing in onMount
		// (address/ground restore first, Tier 4+ proof before delivery)
		// Skip address gate — it shows the old NFC/Gov ID modal which is wrong here
		if (FEATURES.CONGRESSIONAL && template.deliveryMethod === 'cwc' && data.user) {
			void openTemplateModal(data.user);
			return;
		}

		// Tier 2+ already verified — skip address gate entirely
		// guestState address also counts (Cypherpunk: no PII on User model)
		if (trustTier >= 2 || guestState.state?.address) {
			void openTemplateModal(data.user);
			return;
		}

		const flow = analyzeEmailFlow(template, data.user, { trustTier });

		if (flow.nextAction === 'address') {
			// Need address collection (non-CWC templates only)
			modalActions.openModal('address-modal', 'address', {
				template,
				source,
				mode: 'collection',
				onComplete: async (detail: AddressModalDetail) => {
					await _handleAddressSubmit(detail);
				}
			});
		} else {
			// Ready to send (or any other state) — open template modal
			void openTemplateModal(data.user);
		}
	}

	/**
	 * Find-your-representatives affordance. A guest never gets a direct
	 * address-collection oracle: they must log in first, then enter their
	 * address — the same authenticated flow as any user. Only once logged in
	 * does this open the address modal directly.
	 */
	function handleFindYourReps() {
		if (!data.user) {
			// Route to login first (same entry the guest stance buttons use).
			void openTemplateModal(null);
			return;
		}
		modalActions.openModal('address-modal', 'address', {
			template,
			source,
			mode: 'collection',
			onComplete: async (detail: AddressModalDetail) => {
				await _handleAddressSubmit(detail);
			}
		});
	}

	// === Power Landscape state ===

	// Access server data with proper types (PageData doesn't include PL fields yet)
	interface PowerLandscapeData {
		positionCounts?: { support: number; oppose: number; districts: number };
		existingPosition?: { stance: string; registrationId: string } | null;
		districtOfficials?: DistrictOfficialInput[];
		recipientConfig?: RecipientConfig;
		engagementByDistrict?: EngagementData | null;
		userDistrictCode?: string | null;
		viewerIsConstituent?: boolean;
		viewerIsAuthor?: boolean;
	}
	const pl = $derived(data as unknown as PowerLandscapeData);

	// Landscape computation. `viewerIsConstituent` gates the possessive "YOUR
	// REPRESENTATIVES" label: only the author or a viewer with a real
	// verified/entered-address district may see targets framed as their own.
	const landscape = $derived(
		mergeLandscape(
			pl.recipientConfig?.decisionMakers ?? [],
			pl.districtOfficials ?? [],
			data.viewerIsConstituent ?? false
		)
	);

	// UI state
	let contactedRecipients = $state(new Set<string>());
	let departingRecipients = $state(new Set<string>());

	// The viewer's own past self-reports, from the server. Deliberately a SEPARATE
	// set from `contactedRecipients`: this one only annotates a card, it never
	// takes the write button away, so a stale or mismatched id costs an annotation
	// and never a send. Ids are minted by the same `slugify` that mints
	// `LandscapeMember.id`, so a name that no longer merges simply doesn't match.
	const priorContactIds = $derived(
		data.priorContacts.state === 'present'
			? new Set(data.priorContacts.value.map((c) => slugify(c.name)))
			: new Set<string>()
	);

	// Send confirmation peak (P2): a mailto handoff only tells us the mail app
	// OPENED, never that mail was sent. "contacted" is set ONLY on an explicit
	// confirm — never a tab-return/timer heuristic.
	let sendConfirmation = $state<{
		memberIds: string[];
		recipientNames: string[];
		// Delivery detail threaded for the on-confirm /api/deliveries/record POST.
		// A DELIVERY is a confirmed COUNT, so it must reflect the explicit confirm —
		// not the mailto launch (a dismissed peak would otherwise inflate server counts).
		recipients: { name: string; email?: string; deliveryMethod: 'email' }[];
		attestationLine?: string;
		messageText: string;
	} | null>(null);
	let batchRegistrationState = $state<'idle' | 'registering' | 'complete'>('idle');

	// A message the mail app cannot be handed says so out loud. Silence here is a
	// dead click: the user presses send and nothing happens, on any lane. A send
	// refused by moderation reports through this same surface.
	let sendBlocked = $state<string | null>(null);

	// Every send entry now awaits the moderation round trip, so each needs a
	// re-entry guard: a second click mid-flight would otherwise send twice.
	let sendModerating = $state(false);

	// One failure path for both send lanes. On a block NOTHING else runs — no
	// in-flight marker, no attempt metric, no send peak, no navigation.
	function handleSendBlocked(assembly: Extract<MailtoAssembly, { ok: false }>) {
		batchRegistrationState = 'idle';
		sendBlocked = assembly.message;
	}

	/**
	 * The one way this page opens the send modal. The sender's typed words are
	 * gated here and then handed to the modal, so the modal lane cannot become the
	 * one path that carries unmoderated text into a mailto.
	 */
	async function openTemplateModal(modalUser: typeof data.user | null) {
		sendBlocked = null;

		// The lane is keyed on the user the modal will actually see — several call
		// sites hand it null deliberately, and a guest on a congressional template
		// goes out through the mailto relay, which carries the note. Refuse here,
		// with the reason, rather than handing the modal words its lane discards.
		if (!laneCarriesSenderText(template, modalUser) && personalConnectionValue.trim()) {
			sendBlocked = SENDER_TEXT_NOT_CARRIED_REASON;
			return;
		}

		if (sendModerating) return;
		sendModerating = true;
		// One read of the mutable field per send, taken here and named. Everything
		// downstream works from the verdict this produces, never from the field.
		const submittedText = personalConnectionValue;
		// The modal resolves its own recipients downstream, so this lane cannot name
		// the addressed set and takes the strict policy rather than guessing one.
		const moderation = await moderatePersonalConnection(submittedText, template.slug, undefined);
		sendModerating = false;
		if (!moderation.approved) {
			sendBlocked = moderation.reason;
			return;
		}
		// The field is mutable and the await is a window. If it moved, the verdict
		// in hand is about bytes nobody intends to send any more — refuse and say
		// so, rather than delivering words the sender already replaced.
		if (!isCurrent(moderation.reviewed, personalConnectionValue)) {
			sendBlocked = SENDER_TEXT_CHANGED_REASON;
			return;
		}

		modalActions.openModal('template-modal', 'template_modal', {
			template,
			user: modalUser,
			// The reviewed bytes, never a re-read of the live field.
			personalConnection: moderation.reviewed.text
		});
	}

	// Bounce reporting state
	let reportedBounces = $state(new Set<string>());
	let reportingBounce = $state<string | null>(null);

	// Contextual share message shifts from action-page invitation to route-handoff evidence.
	const shareMessage = $derived(
		generateShareMessage(
			{
				template: {
					title: template.title,
					domain: template.domain || 'advocacy',
					description: template.description
				},
				contactedNames: [...contactedRecipients]
					.map((id) => {
						const allMembers = [
							...landscape.roleGroups.flatMap((g) => g.members),
							...(landscape.districtGroup?.members ?? [])
						];
						return allMembers.find((m) => m.id === id)?.name;
					})
					.filter((n): n is string => !!n),
				totalRecipients: landscape.totalCount,
				shareUrl
			},
			'medium'
		)
	);

	// P2: contact is confirmed EXPLICITLY (the send-confirmation peak), not by a
	// tab-return/timer heuristic. Yes → promote in-flight to contacted.
	function confirmSendContacted() {
		if (!sendConfirmation) return;
		const ids = sendConfirmation.memberIds;
		contactedRecipients = new Set([...contactedRecipients, ...ids]);
		departingRecipients = new Set([...departingRecipients].filter((id) => !ids.includes(id)));
		if (batchRegistrationState === 'registering') batchRegistrationState = 'complete';

		// DELIVERY record fires HERE — on the explicit confirm, the same moment
		// contact is set — never on the mailto launch. A delivery is a confirmed
		// COUNT, so a dismissed/un-sent peak must not record one (consistent with P2:
		// contacted only on confirm). Fire-and-forget; stance-agnostic civic action.
		// Delivery persistence needs only the canonical public name + method.
		// Recipient email stays in the local mailto flow and never enters the
		// tracking request or Convex delivery history.
		const recipients = sendConfirmation.recipients.map(({ name, deliveryMethod }) => ({
			name,
			deliveryMethod
		}));
		if (data.user?.id && recipients.length > 0) {
			fetch('/api/deliveries/record', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ templateId: template.id, recipients }),
				keepalive: true
			}).catch(() => {});
		}
		// What the sender chose, as ids, on the same explicit confirm. Their words
		// stay in their mail client.
		if (issueFlow && issueSelection) {
			fetch('/api/templates/issue/send-shape', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ templateId: template.id, selection: issueSelection }),
				keepalive: true
			}).catch(() => {});
		}
	}

	// Close/dismiss without a confirmed send → revert the still-in-flight cards
	// (nothing was confirmed contacted; never leave a false "contacted").
	function closeSendConfirmation() {
		if (sendConfirmation) {
			const ids = sendConfirmation.memberIds;
			departingRecipients = new Set([...departingRecipients].filter((id) => !ids.includes(id)));
			if (batchRegistrationState === 'registering') batchRegistrationState = 'idle';
		}
		sendConfirmation = null;
	}

	// Initialize positionState from server data on template change
	$effect(() => {
		const tmplId = template.id;
		const existing = pl.existingPosition ?? null;
		const counts = pl.positionCounts;

		// Recipients are present from first render — the landscape is the strong center
		// of this surface, not something unlocked by stance. Users arrive with momentum
		// from a directional template title; their stance is already embedded in the
		// click. Stance registration (when DEBATE is on) is subsidiary coordination
		// signal, not a gate.
		//
		// Populate positionState for stance UI + count display (used by
		// StanceRegistration when DEBATE is enabled, and restored for returning users
		// who already registered a position).
		if (existing) {
			positionState.restore(
				tmplId,
				existing.stance as 'support' | 'oppose',
				existing.registrationId,
				counts ?? { support: 0, oppose: 0, districts: 0 }
			);
		} else {
			positionState.init(tmplId, counts);
		}
	});

	// Auto-scroll to PowerLandscape on creator arrival (separate effect for reactivity isolation)
	$effect(() => {
		if (browser && ($page.state as Record<string, unknown>)?.fromPublish) {
			tick().then(() => {
				document.getElementById('power-landscape')?.scrollIntoView({
					behavior: 'smooth',
					block: 'start'
				});
			});
		}
	});

	function handleRegistered(stance: 'support' | 'oppose') {
		if (stance === 'oppose') {
			// Oppose → route into deliberation
			const userTier = data.user?.trust_tier ?? 0;
			const hasDebate = !!(data.debate as DebateData | null);

			if (userTier >= 3 && !hasDebate) {
				// Tier 3+ with no debate: spark one immediately
				modalActions.openModal('debate-modal', 'debate', {
					template,
					user: data.user,
					mode: 'initiate'
				});
			} else if (hasDebate) {
				// Debate exists: scroll to it
				tick().then(() => {
					document.querySelector('[data-debate-surface]')?.scrollIntoView({
						behavior: 'smooth',
						block: 'start'
					});
				});
			}
			// Tier < 3 with no debate: StanceRegistration shows verify CTA inline
		}
	}

	async function handleWriteTo(member: LandscapeMember) {
		sendBlocked = null;
		// Resolve any pending send confirmation first (defense-in-depth — the peak's
		// modal backdrop + focus trap already block interaction with the cards behind).
		if (sendConfirmation) return;
		// One read of the mutable field per send, taken at entry. The bytes that get
		// moderated and the bytes that get assembled are then the same read.
		const submittedText = senderText();
		if (member.deliveryRoute === 'cwc') {
			// Congressional officials: route through existing CWC modal infrastructure
			// TemplateModal handles tier-based routing (mailto for T1-2, ZKP for T3+)
			await openTemplateModal(data.user);
		} else if (member.deliveryRoute === 'email' && member.email) {
			// Moderation and the bounded suppression lookup are independent. Start
			// both together; neither result is erased if the other finishes first.
			if (sendModerating) return;
			if (issueFlow && !submittedText.trim()) {
				sendBlocked = ISSUE_DRAFT_REQUIRED_REASON;
				return;
			}
			sendModerating = true;
			const [moderation, suppression] = await Promise.all([
				moderatePersonalConnection(submittedText, template.slug, [member.email]),
				buildDoNotContactZone(template.slug, [member.email])
			]);
			sendModerating = false;
			if (!moderation.approved) {
				sendBlocked = moderation.reason;
				return;
			}
			// Before anything is marked in flight, counted, or handed to the OS: the
			// reviewed bytes must still be the bytes on screen.
			if (!isCurrent(moderation.reviewed, senderText())) {
				sendBlocked = SENDER_TEXT_CHANGED_REASON;
				return;
			}
			if (suppression.state !== 'present') {
				sendBlocked = describeDoNotContactFailure(suppression);
				return;
			}

			// Direct mailto — the resolved letter handed to the OS mail app, no intermediate compose view
			const districtName = data.userDistrictCode ?? '';
			const subject = template.subject || template.title;

			const trustTier = data.user?.trust_tier ?? 0;
			const attestation =
				buildAttestation({
					trustTier,
					method: (data.user?.verification_method ?? null) as VerificationMethod,
					districtCode: districtName || data.userDistrictCode,
					credentialHash: data.user?.credentialHash ?? null
				}).block ?? undefined;

			// The resolver places the sender's words at the author's placeholder — this
			// lane names the text and nothing more. The bytes come from the verdict,
			// so what is composed is exactly what moderation saw.
			// In the issue flow the reviewed draft IS the body; the author's letter is
			// not sent.
			const resolvedBody = issueFlow
				? moderation.reviewed.text.trim()
				: resolveTemplate(template, data.user ?? null, {
						personalConnection: moderation.reviewed.text
					}).body.replace(/\[District\]/g, districtName);

			const assembly = assembleMailto({
				recipients: [member.email],
				subject: subject ?? '',
				zones: {
					body: resolvedBody,
					attestation,
					suppression: suppression.value
				}
			});

			if (!assembly.ok) {
				handleSendBlocked(assembly);
				return;
			}

			// Mail app OPENED, not confirmed sent — mark IN-FLIGHT only and confirm
			// explicitly via the send peak (no optimistic "contacted"). The DELIVERY
			// record (a delivery COUNT) is NOT posted here — it fires only on the
			// explicit confirm inside confirmSendContacted(), so a dismissed/un-sent
			// peak never inflates server counts (consistent with the P2 contract).
			// trackDeliveryAttempt stays here: it is genuinely an attempt metric.
			departingRecipients = new Set([...departingRecipients, member.id]);
			trackDeliveryAttempt(template.id, 'email');

			window.location.href = assembly.url;
			sendConfirmation = {
				memberIds: [member.id],
				recipientNames: [member.name],
				recipients: [
					{ name: member.name, email: member.email ?? undefined, deliveryMethod: 'email' }
				],
				attestationLine: attestation?.split('\n')[0],
				// The copy a no-mail-client user pastes is read off the same assembly
				// that produced the URL — never rebuilt, so the two cannot drift.
				messageText: assembly.messageText
			};
		} else if (member.deliveryRoute === 'form' && member.contactFormUrl) {
			// Web contact form: open in new tab
			window.open(member.contactFormUrl, '_blank', 'noopener,noreferrer');
		}
	}

	async function handleBatchRegister(memberIds: string[]) {
		sendBlocked = null;
		// One read of the mutable field per send, taken at entry. The bytes that get
		// moderated and the bytes that get assembled are then the same read.
		const submittedText = senderText();
		if (sendConfirmation) return; // resolve the pending send peak first
		if (batchRegistrationState === 'registering') return;
		if (issueFlow && !submittedText.trim()) {
			sendBlocked = ISSUE_DRAFT_REQUIRED_REASON;
			return;
		}
		// The in-flight marker is claimed BEFORE the moderation round trip: a second
		// click during the await would otherwise moderate twice and send twice.
		batchRegistrationState = 'registering';

		const allMembers = [
			...landscape.roleGroups.flatMap((g) => g.members),
			...(landscape.districtGroup?.members ?? [])
		];

		const members = memberIds
			.map((id) => allMembers.find((m) => m.id === id))
			.filter((m): m is LandscapeMember => m != null);

		// A no-email selection has no mailbox that needs a link, so it performs no
		// suppression request. Otherwise start it alongside moderation.
		const emailMembers = members.filter((m) => m.email && m.deliveryRoute === 'email');
		// Nothing here can be addressed by mailto, so there is nothing to send. Say so
		// BEFORE the moderation round trip: moderatePersonalConnection is a metered
		// call, and spending it only to fall through to an idle reset is a silent
		// no-op with a delay attached. The routes named are the ones actually present.
		if (emailMembers.length === 0) {
			const routeLabels: Record<string, string> = {
				cwc: 'congressional office',
				email: 'email',
				form: 'contact form',
				phone_only: 'phone',
				recorded: 'position on record only'
			};
			const present = [...new Set(members.map((m) => m.deliveryRoute))].map(
				(route) => routeLabels[route] ?? route
			);
			sendBlocked =
				members.length === 0
					? 'No recipients were selected, so nothing was sent.'
					: `None of these ${members.length} can be reached by email from here${
							present.length > 0 ? ` — their routes are: ${present.join(', ')}` : ''
						}. Nothing was sent. Use each person's card to reach them individually.`;
			batchRegistrationState = 'idle';
			return;
		}
		const suppressionPromise =
			emailMembers.length > 0
				? buildDoNotContactZone(
						template.slug,
						emailMembers.map((m) => m.email!)
					)
				: Promise.resolve(absent());
		const [moderation, suppression] = await Promise.all([
			moderatePersonalConnection(
				submittedText,
				template.slug,
				emailMembers.map((m) => m.email!)
			),
			suppressionPromise
		]);
		if (!moderation.approved) {
			sendBlocked = moderation.reason;
			batchRegistrationState = 'idle';
			return;
		}
		// Same guard as the single lane, and it must release the in-flight marker
		// this function claimed at entry — every other refusal here does.
		if (!isCurrent(moderation.reviewed, senderText())) {
			sendBlocked = SENDER_TEXT_CHANGED_REASON;
			batchRegistrationState = 'idle';
			return;
		}
		if (emailMembers.length > 0 && suppression.state !== 'present') {
			sendBlocked = describeDoNotContactFailure(suppression);
			batchRegistrationState = 'idle';
			return;
		}

		// Build single mailto with all email-bearing members in To:
		if (emailMembers.length > 0) {
			const districtName = data.userDistrictCode ?? '';
			const subject = template.subject || template.title;

			const trustTier = data.user?.trust_tier ?? 0;
			const attestation =
				buildAttestation({
					trustTier,
					method: (data.user?.verification_method ?? null) as VerificationMethod,
					districtCode: districtName || data.userDistrictCode,
					credentialHash: data.user?.credentialHash ?? null
				}).block ?? undefined;

			// The reviewed bytes, never a re-read of the live field.
			const resolvedBody = issueFlow
				? moderation.reviewed.text.trim()
				: resolveTemplate(template, data.user ?? null, {
						personalConnection: moderation.reviewed.text
					})
						.body.replace(/\[District\]/g, districtName)
						.trim();

			const assembly = assembleMailto({
				recipients: emailMembers.map((m) => m.email!),
				subject: subject ?? '',
				zones: {
					body: resolvedBody,
					attestation,
					suppression: suppression.state === 'present' ? suppression.value : undefined
				}
			});

			if (!assembly.ok) {
				handleSendBlocked(assembly);
				return;
			}

			// Set departing only — the send peak promotes to contacted on an explicit confirm
			departingRecipients = new Set([...departingRecipients, ...emailMembers.map((m) => m.id)]);
			trackDeliveryAttempt(template.id, 'email');

			// The DELIVERY record (a delivery COUNT) is deferred to the explicit
			// confirm in confirmSendContacted() — threaded via sendConfirmation.recipients
			// below. Posting it here (on mailto launch) would inflate server counts for
			// a dismissed/un-sent peak. trackDeliveryAttempt stays — it's an attempt metric.
			window.location.href = assembly.url;
			// In-flight until the user confirms in the send peak (not a return heuristic).
			sendConfirmation = {
				memberIds: emailMembers.map((m) => m.id),
				recipientNames: emailMembers.map((m) => m.name),
				recipients: emailMembers.map((m) => ({
					name: m.name,
					email: m.email ?? undefined,
					deliveryMethod: 'email' as const
				})),
				attestationLine: attestation?.split('\n')[0],
				messageText: assembly.messageText
			};
			return;
		}

		batchRegistrationState = 'idle';
	}

	// Bounce reporting requires address-verified identity (tier 2+); the server
	// rejects lower tiers. Gate the per-recipient affordance so it only surfaces
	// for users who can actually file a report — the action lives on the
	// recipient entity (PowerLandscape → RoleGroup → card), not as an aggregate list.
	const canReportBounce = $derived((data.user?.trust_tier ?? 0) >= 2);

	// Credibility-ladder nudge at the send moment: only for a signed-in,
	// account-verified-but-not-district-confirmed user on a DIRECT (non-CWC)
	// template — the case where email-only sending is genuinely permitted, so
	// "you can send right now · confirm district to count for more" is honest.
	// CWC/congressional requires district proof (a hard gate), so no nudge there.
	const ladderNudgeTier = $derived(data.user?.trust_tier ?? 0);
	const showLadderNudge = $derived(
		!!data.user && ladderNudgeTier >= 1 && ladderNudgeTier < 2 && !isCongressional
	);

	async function handleReportBounce(email: string) {
		if (reportingBounce || reportedBounces.has(email)) return;
		reportingBounce = email;
		try {
			const res = await fetch('/api/emails/report-bounce', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ email })
			});
			if (res.ok) {
				reportedBounces = new Set([...reportedBounces, email]);
			}
		} catch {
			// Silently fail — not critical
		} finally {
			reportingBounce = null;
		}
	}

	async function _handleAddressSubmit(detail: AddressModalDetail) {
		try {
			_isUpdatingAddress = true;

			// Invalidate stale location caches before setting new address
			// Pass userId so encrypted constituent address + session tree state are cleared
			const { invalidateLocationCaches } = await import('$lib/core/identity/cache-invalidation');
			await invalidateLocationCaches(data.user?.id);

			// Signal address submitted immediately — UI reacts before invalidateAll() completes
			_addressSubmitted = true;

			// Cache address locally for guest users (logged-in users get trust_tier bump instead)
			guestState.setAddress(detail.address);

			// Bump trust_tier to 2 (Constituent) via address verification
			if (data.user) {
				try {
					// H1 — trust-context shared across both verify-address branches.
					const { readH1TrustContext } = await import('$lib/core/identity/session-credentials');
					const h1TrustContext = await readH1TrustContext(data.user.id);
					if (detail.districtCommitment) {
						// ZKP path: commitment already computed client-side by AddressCollectionForm.
						// Server uses the geocoded coordinates (FU-1.1) to recompute the expected
						// commitment and reject mismatches; coordinates leak nothing the server
						// didn't already learn during /api/location/resolve-address.
						const verifyRes = await fetch('/api/identity/verify-address', {
							method: 'POST',
							headers: { 'Content-Type': 'application/json' },
							body: JSON.stringify({
								district_commitment: detail.districtCommitment,
								slot_count: detail.commitmentSlotCount,
								verification_method: 'shadow_atlas',
								coordinates:
									(detail as { coordinates?: { lat: number; lng: number } | null }).coordinates ??
									undefined,
								...h1TrustContext
							})
						});
						const verifyResult = await verifyRes.json().catch(() => ({}));
						if (!verifyRes.ok) {
							console.error(
								'[TemplateFlow] verify-address (shadow_atlas) failed:',
								verifyRes.status
							);
							throw new Error(
								typeof verifyResult.error === 'string'
									? verifyResult.error
									: 'Address verification failed'
							);
						} else {
							await persistAttestedGround(data.user.id, detail, verifyResult);
						}
					} else if (detail.streetAddress && detail.city && detail.state && detail.zip) {
						// Fallback: IPFS unavailable, resolve server-side
						const resolveRes = await fetch('/api/location/resolve-address', {
							method: 'POST',
							headers: { 'Content-Type': 'application/json' },
							body: JSON.stringify({
								street: detail.streetAddress,
								city: detail.city,
								state: detail.state,
								zip: detail.zip
							})
						});
						if (resolveRes.ok) {
							const resolved = await resolveRes.json();
							if (resolved.resolved && resolved.district?.code) {
								const verifyRes = await fetch('/api/identity/verify-address', {
									method: 'POST',
									headers: { 'Content-Type': 'application/json' },
									body: JSON.stringify({
										district: resolved.district.code,
										verification_method: 'civic_api',
										officials: resolved.officials ?? [],
										...h1TrustContext
									})
								});
								const verifyResult = await verifyRes.json().catch(() => ({}));
								if (verifyRes.ok) {
									await persistAttestedGround(
										data.user.id,
										detail,
										verifyResult,
										resolved.district.code
									);
								} else {
									throw new Error(
										typeof verifyResult.error === 'string'
											? verifyResult.error
											: 'Address verification failed'
									);
								}
							}
						}
					}
				} catch (verifyErr) {
					console.error('[TemplateFlow] verify-address failed');
					showGroundPersistenceFailure(verifyErr);
					_addressSubmitted = false;
					return;
				}
			}

			// Close address modal and proceed to template modal
			modalActions.closeModal('address-modal');
			await openTemplateModal(data.user);

			// Refresh page data so trust tier updates everywhere
			await invalidateAll();
		} catch (error) {
			console.error('[TemplateFlow] Error in _handleAddressSubmit');
			if (data.user) {
				showGroundPersistenceFailure(error);
				_addressSubmitted = false;
				return;
			}
			modalActions.closeModal('address-modal');
			await openTemplateModal(data.user);
		} finally {
			_isUpdatingAddress = false;
		}
	}
</script>

<svelte:head>
	<title>{template.title} | Commons</title>
	<meta name="description" content={template.description} />

	<!-- Open Graph / Facebook -->
	<meta property="og:type" content="website" />
	<meta property="og:url" content={shareUrl} />
	<meta property="og:title" content={template.title} />
	<meta property="og:description" content={socialProofDescription} />
	<meta property="og:site_name" content="Commons" />
	<meta property="og:image" content="{shareUrl.split('?')[0]}/og-image" />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta property="og:image:alt" content="{template.title} - Confirm your route on Commons" />

	<!-- Twitter -->
	<meta property="twitter:card" content="summary_large_image" />
	<meta property="twitter:url" content={shareUrl} />
	<meta property="twitter:title" content={template.title} />
	<meta property="twitter:description" content={socialProofDescription} />
	<meta property="twitter:image" content="{shareUrl.split('?')[0]}/og-image" />
	<meta property="twitter:image:alt" content="{template.title} - Confirm your route on Commons" />
</svelte:head>

<!-- Template content with zoned layout: Orient → Commit → Act -->
<div class="py-6">
	<!-- ORIENT: Template header (single column, clean context) -->
	<div class="mb-6">
		<h1 class="mb-3 text-3xl font-bold text-slate-900 sm:text-4xl">
			{template.title}
		</h1>
		<p class="mb-3 text-lg text-slate-600">{template.description}</p>

		<!-- Template metadata — single scannable line -->
		<div class="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
			<ShareButton
				url={shareUrl}
				_title={template.title}
				message={shareMessage}
				variant="secondary"
				size="sm"
				onShared={() => trackTemplateShare(template.id, 'share')}
			/>
			<Badge variant={isCongressional ? 'congressional' : 'direct'}>
				{isCongressional ? `${labels.legislativeBody} Delivery` : 'Direct Outreach'}
			</Badge>
			{#if template.domain}
				<span class="font-brand text-sm font-medium" style="color: oklch(0.45 0.08 {hue})"
					>{template.domain}</span
				>
			{/if}
			{#if template.topics?.length}
				{#each template.topics.slice(0, 3) as topic}
					<span class="topic-pill" style="--card-hue: {hue}">{topic}</span>
				{/each}
				{#if template.topics.length > 3}
					<span class="topic-pill-overflow" style="--card-hue: {hue}"
						>+{template.topics.length - 3}</span
					>
				{/if}
			{/if}
			{#if FEATURES.CONGRESSIONAL && (data.user?.trust_tier ?? 0) >= 4 && template.deliveryMethod === 'cwc'}
				<span class="flex items-center gap-1 text-green-600">
					<VerificationBadge showText={false} />
					Enhanced Credibility
				</span>
			{/if}
			{#if FEATURES.ENGAGEMENT_METRICS && (template.send_count || 0) >= 5}
				<span class="flex items-center gap-1.5 text-slate-400">
					<Users class="h-3.5 w-3.5" />
					{template.send_count.toLocaleString()} routes confirmed
				</span>
			{/if}
			<!-- Views: pending DP analytics pipeline (tasks #31-32) -->
		</div>
	</div>

	<!-- COMMIT: Stance registration — pre-grid position is intentional.
	     Stance is intrinsically linked to DEBATE market mechanics: support/
	     oppose only have truth-consequence when staked as claims in an LMSR
	     market that resolves. In that world, stance is a bifurcating routing
	     decision (support→act on landscape; oppose→deliberate in debate), which
	     legitimately precedes the landscape grid. TODO(DEBATE): when flipping
	     FEATURES.DEBATE on, re-validate this positioning against the felt
	     arc — users should still perceive recipients as primary, with stance
	     as a meaningful market-entry act, not a poll gate. -->
	{#if FEATURES.DEBATE && FEATURES.STANCE_POSITIONS}
		<div class="my-6 border-y border-slate-200/80 py-4">
			<!-- Debate signal — contextualizes the support/oppose decision -->
			{#if FEATURES.DEBATE}
				<DebateSignal debate={(data.debate as DebateData) ?? null} variant="inline" />
			{/if}

			{#if data.user && data.user.is_verified}
				<!-- Authenticated: real stance registration -->
				<StanceRegistration
					templateId={template.id}
					onRegistered={handleRegistered}
					recipientCount={landscape.totalCount}
					{isCongressional}
					debateExists={!!(data.debate as DebateData | null)}
					canInitiateDebate={(data.user?.trust_tier ?? 0) >= 3 &&
						!(data.debate as DebateData | null)}
					onChallenge={() => {
						const hasDebate = !!(data.debate as DebateData | null);
						if (hasDebate) {
							// Join existing debate
							modalActions.openModal('debate-modal', 'debate', {
								template,
								user: data.user,
								debate: data.debate,
								mode: 'participate'
							});
						} else {
							// Initiate new debate
							modalActions.openModal('debate-modal', 'debate', {
								template,
								user: data.user,
								mode: 'initiate'
							});
						}
					}}
					onVerifyForChallenge={data.user
						? () => {
								if ((data.user!.trust_tier ?? 0) < 2) {
									modalActions.openModal('address-modal', 'address', {
										template,
										user: data.user,
										context: 'debate'
									});
								} else {
									modalActions.openModal('identity-verification-modal', 'identity-verification', {
										userId: data.user!.id,
										userEmail: decryptedUser.email ?? undefined,
										templateSlug: template.slug,
										onComplete: async () => {
											await invalidateAll();
										}
									});
								}
							}
						: undefined}
				/>
			{:else}
				<!-- Guest / no identity: stance-first framing that routes to auth -->
				{@const rcLabel =
					landscape.totalCount > 0
						? isCongressional
							? landscape.totalCount === 1
								? '1 representative'
								: `${landscape.totalCount} representatives`
							: landscape.totalCount === 1
								? '1 decision-maker'
								: `${landscape.totalCount} decision-makers`
						: isCongressional
							? 'representatives'
							: 'decision-makers'}
				<div class="space-y-3">
					<p class="flex items-center gap-1.5 text-sm text-slate-600">
						<span>Contact {rcLabel}</span>
						<span class="text-slate-400">&rarr;</span>
						<span class="text-slate-500">first, where do you stand?</span>
					</p>
					<div class="flex flex-wrap items-center gap-3">
						<button
							class="bg-participation-primary-600 hover:bg-participation-primary-700 flex min-h-[44px] flex-1 items-center justify-center rounded-lg px-5 py-2.5 text-sm font-medium text-white transition-colors sm:flex-none"
							onclick={() => {
								if (!data.user) {
									void openTemplateModal(null);
								} else {
									handlePostAuthFlow();
								}
							}}
						>
							I support this
						</button>
						<button
							class="flex min-h-[44px] flex-1 items-center justify-center rounded-lg border border-red-200 bg-red-50 px-5 py-2.5 text-sm font-medium text-red-700 transition-colors hover:bg-red-100 sm:flex-none"
							onclick={() => {
								if (!data.user) {
									void openTemplateModal(null);
								} else {
									handlePostAuthFlow();
								}
							}}
						>
							I oppose this
						</button>
					</div>
				</div>
			{/if}
		</div>
	{/if}

	<!-- ACT: Two-column field — message as sticky reference, landscape as primary workspace -->
	<div
		class="overflow-x-clip lg:grid lg:items-start lg:gap-8 {landscape.totalCount > 3
			? 'lg:grid-cols-[2fr_3fr]'
			: 'lg:grid-cols-[3fr_2fr]'}"
	>
		<!-- LEFT: Message preview — sticky reference while landscape scrolls -->
		<div class="min-w-0 lg:sticky lg:top-6 lg:self-start">
			<div class="rounded-md border border-slate-200 bg-white">
				{#if addressRequired}
					<!-- Address Required Notice -->
					<div class="border-b border-amber-200 bg-amber-50 px-6 py-4">
						<div class="flex items-center gap-3">
							<div class="flex h-8 w-8 items-center justify-center rounded-full bg-amber-100">
								<svg class="h-4 w-4 text-amber-600" fill="currentColor" viewBox="0 0 20 20">
									<path
										fill-rule="evenodd"
										d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z"
										clip-rule="evenodd"
									/>
								</svg>
							</div>
							<div>
								<h3 class="text-sm font-semibold text-amber-900">Address Required</h3>
								<p class="text-xs text-amber-700">
									They only count messages from their district. No address = no impact.
								</p>
							</div>
							<Button variant="secondary" onclick={handleFindYourReps} classNames="ml-auto">
								Add Address
							</Button>
						</div>
					</div>
				{/if}

				{#if issueFlow && data.issue}
					<IssueSendFlow
						shape={data.issue.shape}
						sources={data.issue.sources}
						slug={template.slug}
						tallies={data.issueTallies}
						senderName={data.user?.name ?? ''}
						signedIn={!!data.user}
						onSignIn={() => void openTemplateModal(null)}
						bind:draft={issueDraft}
						bind:selection={issueSelection}
						onReady={() => {
							document
								.getElementById('power-landscape')
								?.scrollIntoView({ behavior: 'smooth', block: 'start' });
						}}
					/>
				{:else}
					<TemplatePreview
						{template}
						context="page"
						user={data.user
							? {
									id: data.user.id,
									name: data.user.name,
									trust_tier: data.user.trust_tier,
									district_code: data.userDistrictCode ?? undefined,
									verification_method: data.user.verification_method,
									credentialHash: data.user.credentialHash
								}
							: null}
						showEmailModal={false}
						{debateResolution}
						bind:personalConnectionValue
						onEmailModalClose={() => {
							/* Intentionally empty - modal close handled elsewhere */
						}}
						onScroll={() => {
							/* Intentionally empty - scroll handling not needed */
						}}
						expandToContent={true}
						onOpenModal={() => void openTemplateModal(data.user)}
						onSendMessage={async () => {
							// Scroll to Power Landscape — no batch mailto
							await tick();
							document
								.getElementById('power-landscape')
								?.scrollIntoView({ behavior: 'smooth', block: 'start' });
						}}
						onVerifyAddress={FEATURES.ADDRESS_SPECIFICITY === 'district'
							? handleFindYourReps
							: undefined}
						onVerifyIdentity={data.user
							? () => {
									modalActions.openModal('identity-verification-modal', 'identity-verification', {
										userId: data.user!.id,
										userEmail: decryptedUser.email ?? undefined,
										templateSlug: template.slug,
										onComplete: async () => {
											await invalidateAll();
										}
									});
								}
							: undefined}
					/>
				{/if}
			</div>
		</div>

		<!-- RIGHT: Relational field — who you're writing to, who's with you, what's been contested -->
		<div class="mt-8 min-w-0 space-y-8 lg:mt-0">
			{#if showLadderNudge}
				<!-- Send-moment ladder nudge: the present value + the climb, never a wall.
				     Email-only sending already works here; this just makes the upgrade legible. -->
				<CredibilityLadder
					compact
					currentTier={ladderNudgeTier}
					onClimb={() =>
						modalActions.openModal('address-modal', 'address', {
							template,
							source,
							mode: 'collection',
							onComplete: async (detail: AddressModalDetail) => {
								await _handleAddressSubmit(detail);
							}
						})}
				/>
			{/if}
			<!-- Power Landscape: the strong center — who holds power, present from first render -->
			<div id="power-landscape">
				<PowerLandscape
					{template}
					decisionMakers={pl.recipientConfig?.decisionMakers ?? []}
					districtOfficials={pl.districtOfficials ?? []}
					{contactedRecipients}
					{departingRecipients}
					{priorContactIds}
					onWriteTo={handleWriteTo}
					onBatchRegister={handleBatchRegister}
					{isCongressional}
					viewerIsConstituent={data.viewerIsConstituent ?? false}
					onVerifyAddress={addressRequired ? handleFindYourReps : undefined}
					registrationState={batchRegistrationState}
					{canReportBounce}
					{reportedBounces}
					{reportingBounce}
					onReportBounce={handleReportBounce}
				/>

				<!-- A send the mail app cannot accept says so, instead of doing nothing -->
				{#if sendBlocked}
					<p
						role="alert"
						class="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
					>
						{sendBlocked}
					</p>
				{/if}

				<!-- Coordination weight — stance tallies are category-error theater without
				     debate market truth-testing mechanics. When DEBATE flips on, support/
				     oppose counts gain meaning (staked claims in an LMSR market). Until
				     then, this block stays dark. A stance-agnostic delivery-count signal
				     is the correct replacement when we want civic-action coordination
				     visibility without the stance overlay. -->
				{#if FEATURES.DEBATE && pl.engagementByDistrict && pl.engagementByDistrict.aggregate && pl.engagementByDistrict.aggregate.total_positions > 0}
					{@const agg = pl.engagementByDistrict.aggregate}
					{@const districts = pl.engagementByDistrict.districts ?? []}
					{@const userDist = districts.find((d) => d.is_user_district)}
					<div class="mt-6 border-t border-slate-200/60 pt-4">
						<div class="flex items-baseline gap-1.5">
							<span class="font-mono text-base font-bold text-slate-800 tabular-nums"
								>{agg.total_positions.toLocaleString()}</span
							>
							<span class="text-sm text-slate-500">coordinating across</span>
							<span class="font-mono text-base font-bold text-slate-800 tabular-nums"
								>{agg.total_districts}</span
							>
							<span class="text-sm text-slate-500"
								>{agg.total_districts === 1 ? 'district' : 'districts'}</span
							>
						</div>
						{#if userDist}
							<div class="mt-1 flex items-baseline gap-1.5">
								<span class="font-mono text-sm font-semibold text-emerald-700 tabular-nums"
									>{userDist.total}</span
								>
								<span class="text-xs text-slate-500">in your district</span>
							</div>
						{/if}
					</div>
				{/if}

				<!-- Bounce reporting now lives on each contacted recipient entity
				     (DecisionMakerLandscapeCard / DistrictOfficialCard) as a
				     hover-revealed "didn't arrive?" flag — recognition in context,
				     not an aggregate wall of names. -->
			</div>

			<!-- Debate surface -->
			{#if FEATURES.DEBATE}
				<DebateSurface
					debate={(data.debate as DebateData) ?? null}
					userTrustTier={data.user?.trust_tier ?? 0}
					userOpposed={positionState.isRegistered && positionState.stance === 'oppose'}
					onInitiateDebate={() => {
						modalActions.openModal('debate-modal', 'debate', {
							template,
							user: data.user,
							mode: 'initiate'
						});
					}}
					onParticipate={() => {
						modalActions.openModal('debate-modal', 'debate', {
							template,
							user: data.user,
							debate: data.debate,
							mode: 'participate'
						});
					}}
					onCoSign={(argumentIndex) => {
						modalActions.openModal('debate-modal', 'debate', {
							template,
							user: data.user,
							debate: data.debate,
							mode: 'cosign',
							cosignArgumentIndex: argumentIndex
						});
					}}
					onVerifyIdentity={data.user
						? () => {
								if (data.user!.trust_tier != null && data.user!.trust_tier < 2) {
									// Tier 0-1: need address first
									modalActions.openModal('address-modal', 'address', {
										template,
										user: data.user,
										context: 'debate'
									});
								} else {
									// Tier 2+: open real mDL identity verification
									modalActions.openModal('identity-verification-modal', 'identity-verification', {
										userId: data.user!.id,
										userEmail: decryptedUser.email ?? undefined,
										templateSlug: template.slug,
										onComplete: async () => {
											await invalidateAll();
										}
									});
								}
							}
						: undefined}
				/>
			{/if}
		</div>
	</div>
</div>

<!-- Mobile debate awareness — sticky banner below lg: breakpoint -->
{#if FEATURES.DEBATE}
	<MobileDebateBanner debate={(data.debate as DebateData) ?? null} />
{/if}

<!-- Send peak (P2): the honest "did it send?" confirm + the proof/share moment -->
{#if sendConfirmation}
	<SendConfirmation
		recipientNames={sendConfirmation.recipientNames}
		attestationLine={sendConfirmation.attestationLine}
		proofUrl={(data.user?.trust_tier ?? 0) >= 2 && data.user?.credentialHash
			? `/v/${data.user.credentialHash}`
			: undefined}
		shareUrl={browser
			? `${window.location.origin}/s/${template.slug}?via=share`
			: `/s/${template.slug}?via=share`}
		{shareMessage}
		messageText={sendConfirmation.messageText}
		onConfirmSent={confirmSendContacted}
		onClose={closeSendConfirmation}
	/>
{/if}
