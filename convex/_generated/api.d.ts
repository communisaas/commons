/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as _actionDomain from "../_actionDomain.js";
import type * as _audienceFilters from "../_audienceFilters.js";
import type * as _authHelpers from "../_authHelpers.js";
import type * as _brandingGate from "../_brandingGate.js";
import type * as _bufferSource from "../_bufferSource.js";
import type * as _campaignStats from "../_campaignStats.js";
import type * as _credentialSelect from "../_credentialSelect.js";
import type * as _cwcXml from "../_cwcXml.js";
import type * as _dashboardStats from "../_dashboardStats.js";
import type * as _downgradeGuard from "../_downgradeGuard.js";
import type * as _emailRecipientFilter from "../_emailRecipientFilter.js";
import type * as _externalIds from "../_externalIds.js";
import type * as _individualAuthoringCap from "../_individualAuthoringCap.js";
import type * as _internalAuth from "../_internalAuth.js";
import type * as _orgHash from "../_orgHash.js";
import type * as _orgKey from "../_orgKey.js";
import type * as _orgKeyUnseal from "../_orgKeyUnseal.js";
import type * as _policy from "../_policy.js";
import type * as _rateLimit from "../_rateLimit.js";
import type * as _segmentMatch from "../_segmentMatch.js";
import type * as _sentry from "../_sentry.js";
import type * as _snsVerify from "../_snsVerify.js";
import type * as _snsVerifyHelpers from "../_snsVerifyHelpers.js";
import type * as _supporterStats from "../_supporterStats.js";
import type * as _tagCounts from "../_tagCounts.js";
import type * as _validators from "../_validators.js";
import type * as _webhookEvents from "../_webhookEvents.js";
import type * as accountabilityReadModel from "../accountabilityReadModel.js";
import type * as agentTraces from "../agentTraces.js";
import type * as analytics from "../analytics.js";
import type * as authOps from "../authOps.js";
import type * as backfill from "../backfill.js";
import type * as blastCleanup from "../blastCleanup.js";
import type * as blasts from "../blasts.js";
import type * as calls from "../calls.js";
import type * as campaigns from "../campaigns.js";
import type * as crons from "../crons.js";
import type * as cutover from "../cutover.js";
import type * as debates from "../debates.js";
import type * as delegation from "../delegation.js";
import type * as donations from "../donations.js";
import type * as email from "../email.js";
import type * as events from "../events.js";
import type * as ground from "../ground.js";
import type * as http from "../http.js";
import type * as intelligence from "../intelligence.js";
import type * as invites from "../invites.js";
import type * as issueShapes from "../issueShapes.js";
import type * as legislation from "../legislation.js";
import type * as lib_accountabilityReadModel from "../lib/accountabilityReadModel.js";
import type * as lib_accountabilityReadModelDb from "../lib/accountabilityReadModelDb.js";
import type * as lib_analyticsPrivacyGate from "../lib/analyticsPrivacyGate.js";
import type * as lib_audienceDispatchGate from "../lib/audienceDispatchGate.js";
import type * as lib_campaignOrgCounters from "../lib/campaignOrgCounters.js";
import type * as lib_campaignProofPacket from "../lib/campaignProofPacket.js";
import type * as lib_campaignReadModel from "../lib/campaignReadModel.js";
import type * as lib_campaignReadModelDb from "../lib/campaignReadModelDb.js";
import type * as lib_coalitionMetrics from "../lib/coalitionMetrics.js";
import type * as lib_coalitionReadingAccess from "../lib/coalitionReadingAccess.js";
import type * as lib_contactAuthority from "../lib/contactAuthority.js";
import type * as lib_credentialHistory from "../lib/credentialHistory.js";
import type * as lib_debateReadModel from "../lib/debateReadModel.js";
import type * as lib_districtHash from "../lib/districtHash.js";
import type * as lib_donationConfirmationSummary from "../lib/donationConfirmationSummary.js";
import type * as lib_emailAbWinnerCandidate from "../lib/emailAbWinnerCandidate.js";
import type * as lib_emailInputBudget from "../lib/emailInputBudget.js";
import type * as lib_emailMergeFields from "../lib/emailMergeFields.js";
import type * as lib_issueShape from "../lib/issueShape.js";
import type * as lib_matterAuthority from "../lib/matterAuthority.js";
import type * as lib_messagePlaceholders from "../lib/messagePlaceholders.js";
import type * as lib_orgConfigurationLimits from "../lib/orgConfigurationLimits.js";
import type * as lib_orgWebhookPolicy from "../lib/orgWebhookPolicy.js";
import type * as lib_personBoundRouteLedger from "../lib/personBoundRouteLedger.js";
import type * as lib_planLimits from "../lib/planLimits.js";
import type * as lib_planUsage from "../lib/planUsage.js";
import type * as lib_planUsageReservations from "../lib/planUsageReservations.js";
import type * as lib_publicAggregatePrivacy from "../lib/publicAggregatePrivacy.js";
import type * as lib_publicDiscovery from "../lib/publicDiscovery.js";
import type * as lib_publicOrganizationDirectory from "../lib/publicOrganizationDirectory.js";
import type * as lib_publicRecipientProvenance from "../lib/publicRecipientProvenance.js";
import type * as lib_publicRoleAddress from "../lib/publicRoleAddress.js";
import type * as lib_publicTemplateDiscoverySource from "../lib/publicTemplateDiscoverySource.js";
import type * as lib_recipientMetrics from "../lib/recipientMetrics.js";
import type * as lib_recipientRoster from "../lib/recipientRoster.js";
import type * as lib_relatedness from "../lib/relatedness.js";
import type * as lib_reputationTier from "../lib/reputationTier.js";
import type * as lib_sessionAuthority from "../lib/sessionAuthority.js";
import type * as lib_shadowAtlasEngagement from "../lib/shadowAtlasEngagement.js";
import type * as lib_shadowAtlasRegistration from "../lib/shadowAtlasRegistration.js";
import type * as lib_smsReplySummary from "../lib/smsReplySummary.js";
import type * as lib_strandedPlaceholderSweep from "../lib/strandedPlaceholderSweep.js";
import type * as lib_supporterAudience from "../lib/supporterAudience.js";
import type * as lib_supporterBrowse from "../lib/supporterBrowse.js";
import type * as lib_supporterInputBudget from "../lib/supporterInputBudget.js";
import type * as lib_tag_concepts from "../lib/tag_concepts.js";
import type * as lib_templateDeliveryMethod from "../lib/templateDeliveryMethod.js";
import type * as lib_templateEndorsementCount from "../lib/templateEndorsementCount.js";
import type * as lib_templateInputBudget from "../lib/templateInputBudget.js";
import type * as lib_templateListProjection from "../lib/templateListProjection.js";
import type * as lib_workflowExecutionCount from "../lib/workflowExecutionCount.js";
import type * as matters from "../matters.js";
import type * as messageJobs from "../messageJobs.js";
import type * as metering from "../metering.js";
import type * as networks from "../networks.js";
import type * as observability from "../observability.js";
import type * as orgWebhooks from "../orgWebhooks.js";
import type * as organizations from "../organizations.js";
import type * as passkeys from "../passkeys.js";
import type * as planUsage from "../planUsage.js";
import type * as positions from "../positions.js";
import type * as resolvedContacts from "../resolvedContacts.js";
import type * as revocations from "../revocations.js";
import type * as seed from "../seed.js";
import type * as seedData from "../seedData.js";
import type * as segments from "../segments.js";
import type * as sessionAuthority from "../sessionAuthority.js";
import type * as sms from "../sms.js";
import type * as submissions from "../submissions.js";
import type * as subscriptions from "../subscriptions.js";
import type * as supporterAudience from "../supporterAudience.js";
import type * as supporters from "../supporters.js";
import type * as targets from "../targets.js";
import type * as templatePage from "../templatePage.js";
import type * as templates from "../templates.js";
import type * as users from "../users.js";
import type * as v1api from "../v1api.js";
import type * as verify from "../verify.js";
import type * as waitlist from "../waitlist.js";
import type * as webhooks from "../webhooks.js";
import type * as workflows from "../workflows.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  _actionDomain: typeof _actionDomain;
  _audienceFilters: typeof _audienceFilters;
  _authHelpers: typeof _authHelpers;
  _brandingGate: typeof _brandingGate;
  _bufferSource: typeof _bufferSource;
  _campaignStats: typeof _campaignStats;
  _credentialSelect: typeof _credentialSelect;
  _cwcXml: typeof _cwcXml;
  _dashboardStats: typeof _dashboardStats;
  _downgradeGuard: typeof _downgradeGuard;
  _emailRecipientFilter: typeof _emailRecipientFilter;
  _externalIds: typeof _externalIds;
  _individualAuthoringCap: typeof _individualAuthoringCap;
  _internalAuth: typeof _internalAuth;
  _orgHash: typeof _orgHash;
  _orgKey: typeof _orgKey;
  _orgKeyUnseal: typeof _orgKeyUnseal;
  _policy: typeof _policy;
  _rateLimit: typeof _rateLimit;
  _segmentMatch: typeof _segmentMatch;
  _sentry: typeof _sentry;
  _snsVerify: typeof _snsVerify;
  _snsVerifyHelpers: typeof _snsVerifyHelpers;
  _supporterStats: typeof _supporterStats;
  _tagCounts: typeof _tagCounts;
  _validators: typeof _validators;
  _webhookEvents: typeof _webhookEvents;
  accountabilityReadModel: typeof accountabilityReadModel;
  agentTraces: typeof agentTraces;
  analytics: typeof analytics;
  authOps: typeof authOps;
  backfill: typeof backfill;
  blastCleanup: typeof blastCleanup;
  blasts: typeof blasts;
  calls: typeof calls;
  campaigns: typeof campaigns;
  crons: typeof crons;
  cutover: typeof cutover;
  debates: typeof debates;
  delegation: typeof delegation;
  donations: typeof donations;
  email: typeof email;
  events: typeof events;
  ground: typeof ground;
  http: typeof http;
  intelligence: typeof intelligence;
  invites: typeof invites;
  issueShapes: typeof issueShapes;
  legislation: typeof legislation;
  "lib/accountabilityReadModel": typeof lib_accountabilityReadModel;
  "lib/accountabilityReadModelDb": typeof lib_accountabilityReadModelDb;
  "lib/analyticsPrivacyGate": typeof lib_analyticsPrivacyGate;
  "lib/audienceDispatchGate": typeof lib_audienceDispatchGate;
  "lib/campaignOrgCounters": typeof lib_campaignOrgCounters;
  "lib/campaignProofPacket": typeof lib_campaignProofPacket;
  "lib/campaignReadModel": typeof lib_campaignReadModel;
  "lib/campaignReadModelDb": typeof lib_campaignReadModelDb;
  "lib/coalitionMetrics": typeof lib_coalitionMetrics;
  "lib/coalitionReadingAccess": typeof lib_coalitionReadingAccess;
  "lib/contactAuthority": typeof lib_contactAuthority;
  "lib/credentialHistory": typeof lib_credentialHistory;
  "lib/debateReadModel": typeof lib_debateReadModel;
  "lib/districtHash": typeof lib_districtHash;
  "lib/donationConfirmationSummary": typeof lib_donationConfirmationSummary;
  "lib/emailAbWinnerCandidate": typeof lib_emailAbWinnerCandidate;
  "lib/emailInputBudget": typeof lib_emailInputBudget;
  "lib/emailMergeFields": typeof lib_emailMergeFields;
  "lib/issueShape": typeof lib_issueShape;
  "lib/matterAuthority": typeof lib_matterAuthority;
  "lib/messagePlaceholders": typeof lib_messagePlaceholders;
  "lib/orgConfigurationLimits": typeof lib_orgConfigurationLimits;
  "lib/orgWebhookPolicy": typeof lib_orgWebhookPolicy;
  "lib/personBoundRouteLedger": typeof lib_personBoundRouteLedger;
  "lib/planLimits": typeof lib_planLimits;
  "lib/planUsage": typeof lib_planUsage;
  "lib/planUsageReservations": typeof lib_planUsageReservations;
  "lib/publicAggregatePrivacy": typeof lib_publicAggregatePrivacy;
  "lib/publicDiscovery": typeof lib_publicDiscovery;
  "lib/publicOrganizationDirectory": typeof lib_publicOrganizationDirectory;
  "lib/publicRecipientProvenance": typeof lib_publicRecipientProvenance;
  "lib/publicRoleAddress": typeof lib_publicRoleAddress;
  "lib/publicTemplateDiscoverySource": typeof lib_publicTemplateDiscoverySource;
  "lib/recipientMetrics": typeof lib_recipientMetrics;
  "lib/recipientRoster": typeof lib_recipientRoster;
  "lib/relatedness": typeof lib_relatedness;
  "lib/reputationTier": typeof lib_reputationTier;
  "lib/sessionAuthority": typeof lib_sessionAuthority;
  "lib/shadowAtlasEngagement": typeof lib_shadowAtlasEngagement;
  "lib/shadowAtlasRegistration": typeof lib_shadowAtlasRegistration;
  "lib/smsReplySummary": typeof lib_smsReplySummary;
  "lib/strandedPlaceholderSweep": typeof lib_strandedPlaceholderSweep;
  "lib/supporterAudience": typeof lib_supporterAudience;
  "lib/supporterBrowse": typeof lib_supporterBrowse;
  "lib/supporterInputBudget": typeof lib_supporterInputBudget;
  "lib/tag_concepts": typeof lib_tag_concepts;
  "lib/templateDeliveryMethod": typeof lib_templateDeliveryMethod;
  "lib/templateEndorsementCount": typeof lib_templateEndorsementCount;
  "lib/templateInputBudget": typeof lib_templateInputBudget;
  "lib/templateListProjection": typeof lib_templateListProjection;
  "lib/workflowExecutionCount": typeof lib_workflowExecutionCount;
  matters: typeof matters;
  messageJobs: typeof messageJobs;
  metering: typeof metering;
  networks: typeof networks;
  observability: typeof observability;
  orgWebhooks: typeof orgWebhooks;
  organizations: typeof organizations;
  passkeys: typeof passkeys;
  planUsage: typeof planUsage;
  positions: typeof positions;
  resolvedContacts: typeof resolvedContacts;
  revocations: typeof revocations;
  seed: typeof seed;
  seedData: typeof seedData;
  segments: typeof segments;
  sessionAuthority: typeof sessionAuthority;
  sms: typeof sms;
  submissions: typeof submissions;
  subscriptions: typeof subscriptions;
  supporterAudience: typeof supporterAudience;
  supporters: typeof supporters;
  targets: typeof targets;
  templatePage: typeof templatePage;
  templates: typeof templates;
  users: typeof users;
  v1api: typeof v1api;
  verify: typeof verify;
  waitlist: typeof waitlist;
  webhooks: typeof webhooks;
  workflows: typeof workflows;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
