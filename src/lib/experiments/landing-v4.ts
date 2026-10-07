/**
 * The landing-page experiment: the current page (`control`) against the
 * data-driven redesign (`v4`, antwork.pen "Landing v4 — Proposal").
 *
 * How a visitor gets a variant:
 *
 * 1. `proxy.ts` sees a landing request with no `aw_lp` cookie, asks PostHog
 *    for the `landing-v4` flag for a fresh id, and stores the answer in the
 *    cookie. PostHog decides the split, so the rollout and the stop button
 *    live in the experiment, not in a deploy.
 * 2. The page reads the cookie (Next merges cookies a proxy sets into the same
 *    request, so the first visit already renders its variant) and renders it.
 * 3. The browser reports the exposure as `$feature_flag_called`, which is what
 *    a PostHog experiment counts, under the visitor's own PostHog person.
 *
 * Bots never get a cookie and always see control, so crawlers index the page
 * that is live for everyone until the experiment is decided. Any failure along
 * the way also falls back to control without a cookie, which keeps it out of
 * the experiment rather than counting it in the wrong arm.
 *
 * Pure module: imported by the proxy, the page and the browser.
 */

export const LANDING_FLAG = 'landing-v4'
export const LANDING_COOKIE = 'aw_lp'
export const LANDING_VARIANTS = ['control', 'v4'] as const
export type LandingVariant = (typeof LANDING_VARIANTS)[number]

/** Thirty days: long enough to span the experiment, so a returning visitor keeps their arm. */
export const LANDING_COOKIE_MAX_AGE = 60 * 60 * 24 * 30

/** `?lp=v4` or `?lp=control` forces an arm, for previewing either page. */
export const LANDING_OVERRIDE_PARAM = 'lp'

const LANDING_PATHS = new Set(['/', '/es', '/es/'])

export function isLandingPath(pathname: string): boolean {
  return LANDING_PATHS.has(pathname)
}

export function parseLandingVariant(value: string | undefined | null): LandingVariant | null {
  return (LANDING_VARIANTS as readonly string[]).includes(value ?? '') ? (value as LandingVariant) : null
}
