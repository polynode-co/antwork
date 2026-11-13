/**
 * The half of the internal-account rule that names no one: any address on
 * Polynode's own domain. Safe in the browser. The personal addresses are in
 * `internal-accounts.ts`, server only, and reach the browser as
 * `AccessFlags.internal` (#2891).
 */
export const INTERNAL_EMAIL_DOMAINS = ['@polynode.co'] as const

export function hasInternalDomain(email: unknown): boolean {
  if (typeof email !== 'string') return false
  const normalised = email.trim().toLowerCase()
  return INTERNAL_EMAIL_DOMAINS.some((domain) => normalised.endsWith(domain))
}
