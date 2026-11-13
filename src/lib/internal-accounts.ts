import { ACCESS_LISTS } from '@/lib/access-lists'
/**
 * Accounts whose activity is ours, not a customer's.
 *
 *
 * Lives in its own module, with no `'use client'`, so the server can apply the
 * same rule. `analytics.ts` is a client module and cannot be imported from an
 * API route.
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
const INTERNAL_EMAIL_DOMAINS = ['@polynode.co'] as const

// Iker's personal addresses, from env (see access-lists.ts).
const INTERNAL_EMAIL_ADDRESSES: ReadonlySet<string> = new Set(ACCESS_LISTS.internalEmails)

export function isInternalEmail(email: unknown): boolean {
  if (typeof email !== 'string') {
    return false
  }
  const normalised = email.trim().toLowerCase()
  return (
    INTERNAL_EMAIL_DOMAINS.some((domain) => normalised.endsWith(domain)) ||
    INTERNAL_EMAIL_ADDRESSES.has(normalised)
  )
}
