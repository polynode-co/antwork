/** What /api/consent-region says about this visitor: whether to ask for cookie consent, and their country. */
export interface VisitorRegion {
  consent: boolean
  country: string | null
}

let pending: Promise<VisitorRegion> | null = null
let known: VisitorRegion | null = null

/**
 * Fetched once per page load and shared: PostHog starts once it's known so
 * every event carries `country` (posthog-before-send.ts), and the cookie banner
 * uses it to decide whether to ask. If the check fails, ask, with no country.
 */
export function visitorRegion(): Promise<VisitorRegion> {
  pending ??= fetch('/api/consent-region', { cache: 'no-store' })
    .then((r) => r.json() as Promise<VisitorRegion>)
    .then((r) => ({ consent: r.consent !== false, country: typeof r.country === 'string' ? r.country : null }))
    .catch(() => {
      // error-reporting: log-only — an unanswered region check asks, which is the safe side.
      return { consent: true, country: null }
    })
    .then((r) => (known = r))
  return pending
}

/** The visitor's country once the region check has answered, else null. */
export function visitorCountry(): string | null {
  return known?.country ?? null
}
