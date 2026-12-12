import { refLabel, sanitizeSignupContext, type SignupContext } from './signup-acquisition'

/**
 * How the visit's source survives the trip through sign-in without a cookie
 * (#3289). Pure, so the URL rules can be tested without a browser.
 *
 * - The magic link opens a new page, often in another browser, so the source
 *   rides on the link itself: `sendSignInLink` puts it on the `/auth/finish`
 *   continue URL as `ft` (`encodeCarry`), and the page that opens reads it back.
 * - UTM tags on a link that lands on `/login?returnUrl=…` (the lifecycle
 *   emails) or on a page the guard bounces to `/login` are read from wherever
 *   in that chain they sit, and put back on the page after sign-in
 *   (`carryUtm`), so that page and checkout still know the campaign.
 *
 * Only a domain, a path, a `ref` label and UTM values travel: never a query string, which can
 * hold a one-time OAuth code.
 */
export const CARRY_PARAM = 'ft'
export const UTM_PARAMS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'] as const

type Compact = { r?: string; p?: string; g?: string; s?: string; m?: string; c?: string; n?: string }

function compact(ctx: SignupContext | undefined): Compact | undefined {
  if (!ctx) return undefined
  let path: string | undefined
  try {
    path = ctx.landingUrl ? new URL(ctx.landingUrl).pathname : undefined
  } catch {
    // error-reporting: log-only — an unparseable landing URL travels without its path.
    path = undefined
  }
  const out: Compact = {
    r: ctx.referringDomain,
    p: path,
    // The landing page's `ref` label only (`refLabel`), never the rest of its query.
    g: refLabel(ctx.landingUrl),
    s: ctx.utmSource,
    m: ctx.utmMedium,
    c: ctx.utmCampaign,
    n: ctx.utmContent,
  }
  const kept = Object.fromEntries(Object.entries(out).filter(([, v]) => typeof v === 'string' && v)) as Compact
  return Object.keys(kept).length ? kept : undefined
}

function expand(raw: unknown, origin: string): SignupContext | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const o = raw as Compact
  let landingUrl: string | undefined
  if (typeof o.p === 'string' && o.p.startsWith('/')) {
    try {
      const url = new URL(o.p, origin)
      const ref = refLabel(typeof o.g === 'string' ? `/?ref=${encodeURIComponent(o.g)}` : undefined)
      if (ref) url.searchParams.set('ref', ref)
      landingUrl = url.href
    } catch {
      // error-reporting: log-only — a bad path is just no landing page.
      landingUrl = undefined
    }
  }
  const ctx = sanitizeSignupContext({
    referringDomain: o.r,
    landingUrl,
    utmSource: o.s,
    utmMedium: o.m,
    utmCampaign: o.c,
    utmContent: o.n,
  })
  delete ctx.timeZone
  return Object.values(ctx).some(Boolean) ? ctx : undefined
}

/** The `ft` value: first touch and the visit's own, compacted. Empty when there is nothing. */
export function encodeCarry(first: SignupContext | undefined, last: SignupContext | undefined): string {
  const f = compact(first)
  const l = compact(last)
  if (!f && !l) return ''
  return JSON.stringify({ ...(f ? { f } : {}), ...(l ? { l } : {}) })
}

export function decodeCarry(
  raw: string | null | undefined,
  origin: string,
): { first?: SignupContext; last?: SignupContext } | null {
  if (!raw || raw.length > 2000) return null
  try {
    const parsed = JSON.parse(raw) as { f?: unknown; l?: unknown }
    const first = expand(parsed?.f, origin)
    const last = expand(parsed?.l, origin)
    return first || last ? { first, last } : null
  } catch {
    // error-reporting: log-only — a mangled link carries nothing, the visit's own touch stands.
    return null
  }
}

/**
 * The page and the URLs nested in it: `/verify-email?continueUrl=` →
 * `/auth/finish?returnUrl=` → the page after sign-in. At most four hops.
 */
function chain(href: string): URL[] {
  const out: URL[] = []
  let current: URL
  try {
    current = new URL(href)
  } catch {
    // error-reporting: log-only — an unreadable URL has nothing to carry.
    return out
  }
  for (let depth = 0; depth < 4; depth++) {
    out.push(current)
    const next = current.searchParams.get('continueUrl') ?? current.searchParams.get('returnUrl')
    if (!next) break
    try {
      current = new URL(next, current.origin)
    } catch {
      // error-reporting: log-only — an unreadable hop ends the chain.
      break
    }
  }
  return out
}

/** The first set of UTM tags in the chain, as `utm_*` → value. */
export function utmFromUrl(href: string): Partial<Record<(typeof UTM_PARAMS)[number], string>> {
  for (const url of chain(href)) {
    const found = Object.fromEntries(
      UTM_PARAMS.map((k) => [k, url.searchParams.get(k)?.trim().slice(0, 300)]).filter(([, v]) => v),
    )
    if (Object.keys(found).length) return found
  }
  return {}
}

/** The `ft` the sign-in link carried, from anywhere in the chain. */
export function carryFromUrl(href: string): { first?: SignupContext; last?: SignupContext } | null {
  for (const url of chain(href)) {
    const carried = decodeCarry(url.searchParams.get(CARRY_PARAM), url.origin)
    if (carried) return carried
  }
  return null
}

/**
 * `path` (a same-origin path + query + hash) with the `utm_*` of `from` added,
 * where `path` has none of its own. Used on the redirect after sign-in.
 */
export function carryUtm(path: string, from: Pick<URLSearchParams, 'get'>): string {
  const tags = UTM_PARAMS.map((k) => [k, from.get(k)] as const).filter(([, v]) => v)
  if (!tags.length) return path
  const hashAt = path.indexOf('#')
  const hash = hashAt >= 0 ? path.slice(hashAt) : ''
  const beforeHash = hashAt >= 0 ? path.slice(0, hashAt) : path
  const queryAt = beforeHash.indexOf('?')
  const base = queryAt >= 0 ? beforeHash.slice(0, queryAt) : beforeHash
  const params = new URLSearchParams(queryAt >= 0 ? beforeHash.slice(queryAt + 1) : '')
  if (UTM_PARAMS.some((k) => params.has(k))) return path
  for (const [k, v] of tags) params.set(k, v!)
  return `${base}?${params.toString()}${hash}`
}
