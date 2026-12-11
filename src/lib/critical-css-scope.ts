import { locales } from '@/i18n/config'

/**
 * Which inline sheet a public page carries in its <head>
 * (`CriticalStyles`, src/components/layout/critical-styles.tsx).
 *
 * - `automate`: the /automate pages. Their sheet is compiled from their own
 *   source alone (`SCOPES` in scripts/critical-css/public-sources.cjs), about
 *   half the `public` one, so the hero's text arrives after half the bytes.
 * - `public`: every other public page, and the 404.
 *
 * `public` holds every rule `automate` does: a page whose scope the document's
 * inline sheet covers needs nothing more to paint.
 */
export type CriticalCssScope = 'public' | 'automate'

const AUTOMATE = new RegExp(`^(?:/(?:${locales.join('|')}))?/automate(?:/|$)`)

/**
 * The scope for a pathname, with or without its locale prefix: the server
 * renders `/en/automate/…` where the browser shows `/automate/…`, and both
 * must pick the same sheet or hydration would not find the server's.
 */
export function criticalCssScope(pathname: string | null | undefined): CriticalCssScope {
  return pathname && AUTOMATE.test(pathname) ? 'automate' : 'public'
}

/** Whether a document that inlined `inlined` already has every rule a `needed` page uses. */
export function scopeCovers(inlined: CriticalCssScope, needed: CriticalCssScope): boolean {
  return inlined === 'public' || inlined === needed
}
