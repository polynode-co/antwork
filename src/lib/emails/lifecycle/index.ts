import { connectedAiNoAccount } from './connected-ai-no-account'
import { connectedAiNoDraft } from './connected-ai-no-draft'
import { draftedNeverPublished } from './drafted-never-published'
import { firstPostPublished } from './first-post-published'
import { signedUpNeverConnected } from './signed-up-never-connected'
import { socialConnectionExpiring } from './social-connection-expiring'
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
  connectedAiNoDraft,
  draftedNeverPublished,
  firstPostPublished,
  socialConnectionExpiring,
]
