import { adminNotice } from './admin-notice'
import { postApproved, postChangesRequested } from './approval-decided'
import { checkoutReminder } from './checkout-reminder'
import { connectAbandoned } from './connect-abandoned'
import { connectedAiNoAccount } from './connected-ai-no-account'
import { connectedAiNoDraft } from './connected-ai-no-draft'
import { draftedNeverPublished } from './drafted-never-published'
import { exploredNoDraft } from './explored-no-draft'
import { facebookNoPages } from './facebook-no-pages'
import { firstPostPublished } from './first-post-published'
import { firstPublishFailed } from './first-publish-failed'
import { foundingOfferEnding } from './founding-offer-ending'
import { freeGraceEnding } from './free-grace-ending'
import { freeGraceEndingToday } from './free-grace-ending-today'
import { freeGraceEnded } from './free-grace-ended'
import { issueReportFixed } from './issue-report-fixed'
import { mediaUploadMissed } from './media-upload-missed'
import { planCancelConfirmed } from './plan-cancel-confirmed'
import { planEnded } from './plan-ended'
import { planEnding } from './plan-ending'
import { paymentAlert } from './payment-alert'
import { paymentFailed } from './payment-failed'
import { paymentFailedLastCall, paymentFailedReminder } from './payment-failed-reminders'
import { paymentFailedBack, paymentFailedEnded, paymentFailedPaused } from './payment-failed-pause'
import { postLimitReached } from './post-limit-reached'
import { pricingChangeNotice } from './pricing-change-notice'
import { holidaySale } from './holiday-sale'
import { routineMissed } from './routine-missed'
import { routineStarter } from './routine-starter'
import { proTrialEnded } from './pro-trial-ended'
import { proTrialEnding } from './pro-trial-ending'
import { proTrialEndingUpdate } from './pro-trial-ending-update'
import { signedUpNeverConnected } from './signed-up-never-connected'
import { socialConnectionExpiring } from './social-connection-expiring'
import { subscribedThankYou } from './subscribed-thank-you'
import { testimonialAsk } from './testimonial-ask'
import { wentQuiet } from './went-quiet'
import { welcomeEn, welcomeEs } from './welcome'
import type { LifecycleEmail } from './types'

export type { LifecycleEmail, LifecycleTarget } from './types'

/**
 * Every lifecycle email PostHog sends, in the order they meet a new user.
 *
 * `test/unit/posthog-email-templates.test.ts` renders this list into
 * `config/posthog/email-templates.json`, and fails if the committed artifact is
 * stale. `scripts/sync-posthog-email-templates.mjs` compares that artifact
 * against what PostHog actually stores.
 */
export const LIFECYCLE_EMAILS: readonly LifecycleEmail[] = [
  welcomeEn,
  welcomeEs,
  signedUpNeverConnected,
  connectedAiNoAccount,
  connectAbandoned,
  facebookNoPages,
  connectedAiNoDraft,
  exploredNoDraft,
  mediaUploadMissed,
  draftedNeverPublished,
  firstPostPublished,
  firstPublishFailed,
  wentQuiet,
  socialConnectionExpiring,
  routineStarter,
  routineMissed,
  foundingOfferEnding,
  freeGraceEnding,
  freeGraceEndingToday,
  freeGraceEnded,
  checkoutReminder,
  subscribedThankYou,
  testimonialAsk,
  proTrialEnding,
  proTrialEndingUpdate,
  proTrialEnded,
  planCancelConfirmed,
  planEnding,
  planEnded,
  paymentFailed,
  paymentFailedReminder,
  paymentFailedLastCall,
  paymentFailedPaused,
  paymentFailedBack,
  paymentFailedEnded,
  paymentAlert,
  postLimitReached,
  pricingChangeNotice,
  holidaySale,
  postApproved,
  postChangesRequested,
  issueReportFixed,
  // Not a lifecycle email: the heads-ups to Iker. Here because it is a
  // workflow email, and this registry is what syncs those.
  adminNotice,
]
