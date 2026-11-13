/**
 * The self-hosting switch (#2853).
 *
 * The marketing site lives in the same Next.js app as the product, because
 * everything it shows is public on antwork.io anyway. Someone running their
 * own copy doesn't want Antwork's landing page, pricing or blog on their
 * domain, so `ANTWORK_SELF_HOSTED=true` turns those routes off: each one
 * redirects to sign-in, `/` included. The app, the docs, the legal pages and
 * every API route are unchanged.
 *
 * Read at request time in `src/proxy.ts` (Node runtime), so it is a plain
 * server variable: no rebuild needed to flip it.
 */

import { locales } from '@/i18n/config'

/** Top-level public routes that only exist to sell Antwork. */
export const MARKETING_ROUTES = [
  'pricing',
  'blog',
  'compare',
  'automate',
  'live',
  'for',
  'tools',
  'socials',
  'about',
  'changelog',
  'integrations',
  'developers',
] as const

export function isSelfHosted(env: Record<string, string | undefined> = process.env): boolean {
  return /^(1|true|yes)$/i.test((env.ANTWORK_SELF_HOSTED ?? '').trim())
}

/**
 * Where a self-hosted deployment sends `pathname` instead, or null to serve it.
 * Keeps the locale prefix, so `/es/pricing` lands on `/es/login`.
 */
export function selfHostedRedirect(pathname: string): string | null {
  const head = pathname.split('/')[1] ?? ''
  const prefix = (locales as readonly string[]).includes(head) ? `/${head}` : ''
  const rest = pathname.slice(prefix.length).replace(/\/+$/, '')
  const first = rest.split('/')[1] ?? ''
  const isHome = rest === ''
  const isMarketing = (MARKETING_ROUTES as readonly string[]).includes(first)
  return isHome || isMarketing ? `${prefix}/login` : null
}
