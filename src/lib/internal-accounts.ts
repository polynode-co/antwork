import { ACCESS_LISTS } from '@/lib/access-lists'
import { hasInternalDomain } from '@/lib/internal-domain'
/**
 * Accounts whose activity is ours, not a customer's.
 *
 * Without it, the team's own addresses would count as customers, and every
 * engagement number would include the people building the product.
 *
 * Server only: the addresses come from `ACCESS_LISTS`, which never reaches the
 * browser (#2891). The browser applies the domain half (`internal-domain.ts`)
 * and gets the rest as `AccessFlags.internal`.
 *
 * Keyed on EMAIL, deliberately, not on Firebase UID. The rule is one domain
 * plus a few addresses and stays true as accounts come and go; the equivalent
 * UID list grows every time an
 * internal account is created, which makes it a third copy of this rule that
 * drifts silently.
 *
 * Keep this list in step with the PostHog project-level `test_account_filters`
 * and with `agent-service/app/analytics/internal.py` — they are three parts of
 * one rule, and drift between them is silent.
 */
// Iker's personal addresses, from env (see access-lists.ts).
const INTERNAL_EMAIL_ADDRESSES: ReadonlySet<string> = new Set(ACCESS_LISTS.internalEmails)

export function isInternalEmail(email: unknown): boolean {
  if (typeof email !== 'string') {
    return false
  }
  const normalised = email.trim().toLowerCase()
  return hasInternalDomain(normalised) || INTERNAL_EMAIL_ADDRESSES.has(normalised)
}
