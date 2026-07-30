/**
 * Which half of antwork.io an event came from.
 *
 * The marketing site (landing, blog, free tools, pricing) and the product
 * (workspace, compose, onboarding) are served from the same host into the same
 * analytics project. Without this dimension every "active users" number mixes a
 * blog bounce with someone scheduling a post, which makes product metrics
 * unusable for decisions.
 *
 * Mirrors the Next.js route groups: `src/app/[locale]/(app)` is the product,
 * `src/app/[locale]/(public)` is marketing.
 */
export type Surface = 'app' | 'marketing'

/** Top-level segments served by the `(app)` route group. */
const APP_SEGMENTS = new Set([
  'home',
  'workspace',
  'onboarding',
  'billing',
  'connect-ai',
])

/** Locale prefixes next-intl may put in front of the path. */
const LOCALES = new Set(['en', 'es'])

/**
 * Classify a pathname. Accepts paths with or without a locale prefix, since the
 * default locale can be omitted (`/workspace/x` and `/es/workspace/x` are both app).
 */
export function surfaceFor(pathname: string): Surface {
  const segments = pathname.split('/').filter(Boolean)

  // Drop a leading locale so `/es/home` classifies the same as `/home`
  if (segments.length > 0 && LOCALES.has(segments[0])) {
    segments.shift()
  }

  const first = segments[0]
  if (first && APP_SEGMENTS.has(first)) {
    return 'app'
  }

  return 'marketing'
}
