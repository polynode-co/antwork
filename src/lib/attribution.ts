// Signup attribution — where a user came from.
//
// The parsing/bucketing core is pure so it can be unit-tested under the repo's
// `jest-environment-node` config (no jsdom). Only the small wrappers at the
// bottom touch `window` / `localStorage`.
//
// First touch is written once and never rewritten. Last touch is refreshed
// whenever the visitor arrives from outside (utm/click-id or an off-site
// referrer) so internal navigation can't clobber it.

export interface AttributionTouch {
  /** Derived bucket — see `deriveChannel`. */
  channel: string
  source: string | null
  medium: string | null
  campaign: string | null
  content: string | null
  term: string | null
  /** First ad click-id present, prefixed with its param name (e.g. `gclid:abc`). */
  clickId: string | null
  referrer: string | null
  referrerHost: string | null
  /** Pathname only — never the query string, which can carry PII. */
  landingPath: string | null
  /** ISO 8601. */
  at: string
}

export interface UserAttribution {
  first: AttributionTouch
  last: AttributionTouch
}

export const ATTRIBUTION_STORAGE_KEY = 'antwork_attribution'

/** Cap on the encoded magic-link `attr` param; longer values are dropped. */
const ATTR_PARAM_MAX_LENGTH = 240
const REFERRER_MAX_LENGTH = 500

const CLICK_ID_PARAMS = ['gclid', 'msclkid', 'fbclid', 'ttclid', 'twclid', 'li_fat_id'] as const
const PAID_SEARCH_CLICK_IDS = ['gclid', 'msclkid']
const PAID_SOCIAL_CLICK_IDS = ['fbclid', 'ttclid', 'twclid', 'li_fat_id']
const PAID_MEDIUMS = ['cpc', 'ppc', 'paid', 'paidsearch', 'paid_search', 'paid-search', 'paidsocial', 'paid_social', 'paid-social']

// Host fragments, matched against the referrer hostname. Order matters:
// `ai_assistant` is checked before search/social so `gemini.google.com` and
// `copilot.microsoft.com` don't fall into `organic_search`.
const AI_ASSISTANT_HOSTS = [
  'chatgpt.com', 'chat.openai.com', 'openai.com',
  'claude.ai', 'perplexity.ai',
  'gemini.google.com', 'copilot.microsoft.com',
]
const SEARCH_HOSTS = ['google.', 'bing.', 'duckduckgo.', 'ecosia.', 'search.brave.', 'yandex.', 'baidu.', 'startpage.']
const SOCIAL_HOSTS = [
  'linkedin.', 'lnkd.in', 'x.com', 'twitter.', 't.co',
  'reddit.', 'facebook.', 'instagram.', 'tiktok.',
  'youtube.', 'youtu.be', 'threads.', 'bsky.',
  'news.ycombinator.', 'producthunt.', 'medium.com', 'dev.to',
]
const SOCIAL_SOURCES = [
  'linkedin', 'twitter', 'x', 'reddit', 'facebook', 'fb', 'instagram', 'ig',
  'tiktok', 'youtube', 'threads', 'bluesky', 'producthunt', 'hackernews',
]
const EMAIL_SOURCES = ['resend', 'newsletter', 'email']

export interface ParseTouchInput {
  /** Raw query string, with or without a leading `?`. */
  search?: string | null
  referrer?: string | null
  pathname?: string | null
  /** Own hostname — a referrer matching it is treated as internal. */
  selfHost?: string | null
  /** ISO timestamp; injected so tests are deterministic. */
  now?: string
}

function clean(value: string | null | undefined): string | null {
  if (!value) return null
  const trimmed = value.trim()
  return trimmed ? trimmed.slice(0, 200) : null
}

function hostOf(url: string | null): string | null {
  if (!url) return null
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '')
  } catch {
    // error-reporting: log-only — a referrer that will not parse as a URL is
    // simply not attributable to a host, and null is how callers ask that.
    return null
  }
}

function matchesAny(host: string | null, fragments: string[]): boolean {
  if (!host) return false
  return fragments.some((fragment) => host.includes(fragment))
}

/**
 * Bucket a touch into a channel. Called by `parseTouch`; exported so the
 * bucketing can be tested and reasoned about on its own.
 */
export function deriveChannel(
  touch: Omit<AttributionTouch, 'channel'> & { isInternalReferrer?: boolean },
): string {
  const medium = touch.medium?.toLowerCase() ?? null
  const source = touch.source?.toLowerCase() ?? null
  const clickIdParam = touch.clickId?.split(':')[0] ?? null
  const host = touch.referrerHost

  if (clickIdParam && PAID_SEARCH_CLICK_IDS.includes(clickIdParam)) return 'paid_search'
  if (clickIdParam && PAID_SOCIAL_CLICK_IDS.includes(clickIdParam)) return 'paid_social'

  const isPaid = medium ? PAID_MEDIUMS.includes(medium) : false
  if (isPaid) {
    return source && SOCIAL_SOURCES.includes(source) ? 'paid_social' : 'paid_search'
  }

  if (medium === 'email' || (source && EMAIL_SOURCES.includes(source))) return 'email'

  // An explicit utm_medium wins over referrer sniffing — the tagger knew better.
  if (medium === 'social') return 'social'
  if (medium === 'referral' && !touch.isInternalReferrer && host) return 'referral'

  if (!touch.isInternalReferrer) {
    if (matchesAny(host, AI_ASSISTANT_HOSTS)) return 'ai_assistant'
    if (matchesAny(host, SEARCH_HOSTS)) return 'organic_search'
    if (matchesAny(host, SOCIAL_HOSTS)) return 'social'
    if (host) return 'referral'
  }

  // No referrer but tagged (e.g. a QR code or a pasted utm link).
  if (source) return 'referral'

  return 'direct'
}

/** Pure. Build a touch from a page view's query string, referrer and path. */
export function parseTouch(input: ParseTouchInput = {}): AttributionTouch {
  const params = new URLSearchParams((input.search ?? '').replace(/^\?/, ''))

  const referrer = clean(input.referrer)?.slice(0, REFERRER_MAX_LENGTH) ?? null
  const referrerHost = hostOf(referrer)
  const selfHost = input.selfHost ? input.selfHost.toLowerCase().replace(/^www\./, '') : null
  const isInternalReferrer = Boolean(referrerHost && selfHost && referrerHost === selfHost)

  let clickId: string | null = null
  for (const param of CLICK_ID_PARAMS) {
    const value = clean(params.get(param))
    if (value) {
      clickId = `${param}:${value}`
      break
    }
  }

  const base = {
    source: clean(params.get('utm_source')) ?? (isInternalReferrer ? null : referrerHost),
    medium: clean(params.get('utm_medium')),
    campaign: clean(params.get('utm_campaign')),
    content: clean(params.get('utm_content')),
    term: clean(params.get('utm_term')),
    clickId,
    referrer: isInternalReferrer ? null : referrer,
    referrerHost: isInternalReferrer ? null : referrerHost,
    landingPath: clean(input.pathname),
    at: input.now ?? new Date().toISOString(),
  }

  return { ...base, channel: deriveChannel({ ...base, isInternalReferrer }) }
}

/**
 * Pure. True when the visitor arrived from outside — a tagged link, an ad
 * click, or an off-site referrer. Internal navigation returns false so it
 * can't overwrite last-touch.
 */
export function isExternalTouch(touch: AttributionTouch): boolean {
  // `source` covers both a bare `?utm_source=…` and the referrer-host fallback;
  // it is null for internal navigation because an internal referrer is dropped.
  return Boolean(touch.clickId || touch.campaign || touch.medium || touch.source || touch.referrerHost)
}

// ---------------------------------------------------------------------------
// Browser wrappers. Every storage access is guarded — Safari private mode and
// hardened browsers throw on localStorage, and attribution must never break
// signup.
// ---------------------------------------------------------------------------

function readStored(): UserAttribution | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(ATTRIBUTION_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as UserAttribution
    return parsed?.first?.channel ? parsed : null
  } catch {
    // error-reporting: log-only — unreadable or malformed stored attribution is
    // treated as "no attribution yet", which is the safe direction.
    return null
  }
}

function writeStored(value: UserAttribution): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(ATTRIBUTION_STORAGE_KEY, JSON.stringify(value))
  } catch {
    // error-reporting: log-only — storage may be blocked in a sandboxed context;
    // the value is best-effort
    // Storage unavailable — attribution is best-effort.
  }
}

/**
 * Record the current page view. Idempotent and safe to call on every route
 * change: first touch is written once, last touch only on external arrivals.
 */
export function captureAttribution(): UserAttribution | null {
  if (typeof window === 'undefined') return null

  const touch = parseTouch({
    search: window.location.search,
    referrer: document.referrer,
    pathname: window.location.pathname,
    selfHost: window.location.hostname,
  })

  const stored = readStored()
  if (!stored) {
    const fresh: UserAttribution = { first: touch, last: touch }
    writeStored(fresh)
    return fresh
  }

  if (isExternalTouch(touch)) {
    const updated: UserAttribution = { first: stored.first, last: touch }
    writeStored(updated)
    return updated
  }

  return stored
}

/**
 * Read attribution for the signup write. Captures first so it doesn't matter
 * whether `AttributionCapture`'s effect or `AuthProvider`'s auth-state handler
 * ran first.
 */
export function readAttributionForSignup(): UserAttribution | null {
  return captureAttribution() ?? readStored()
}

// --- magic-link round trip -------------------------------------------------
// A magic link can be opened in a different browser (or on a different device)
// from the one that requested it, where localStorage is empty. Carry a
// minimal first-touch through the link, mirroring how `website` and
// `returnUrl` are already threaded via `continueParams`.

interface CompactTouch {
  c: string
  s?: string
  m?: string
  p?: string
  l?: string
}

function toBase64Url(value: string): string {
  const b64 = typeof btoa === 'function'
    ? btoa(unescape(encodeURIComponent(value)))
    : Buffer.from(value, 'utf8').toString('base64')
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(value: string): string {
  const b64 = value.replace(/-/g, '+').replace(/_/g, '/')
  return typeof atob === 'function'
    ? decodeURIComponent(escape(atob(b64)))
    : Buffer.from(b64, 'base64').toString('utf8')
}

/** Encode stored first-touch for the sign-in link. Returns undefined when there's nothing worth carrying or it's too long. */
export function encodeAttrParam(): string | undefined {
  const stored = readStored()
  if (!stored) return undefined

  const compact: CompactTouch = { c: stored.first.channel }
  if (stored.first.source) compact.s = stored.first.source
  if (stored.first.medium) compact.m = stored.first.medium
  if (stored.first.campaign) compact.p = stored.first.campaign
  if (stored.first.landingPath) compact.l = stored.first.landingPath

  try {
    const encoded = toBase64Url(JSON.stringify(compact))
    return encoded.length > ATTR_PARAM_MAX_LENGTH ? undefined : encoded
  } catch {
    // error-reporting: log-only — storage may be blocked in a sandboxed context;
    // the value is best-effort
    return undefined
  }
}

/**
 * Seed localStorage from a magic link's `attr` param. No-op when attribution
 * is already stored locally — the local copy is richer and more trustworthy.
 */
export function restoreAttributionFromParam(param: string | null | undefined): void {
  if (!param || typeof window === 'undefined') return
  if (readStored()) return

  try {
    const compact = JSON.parse(fromBase64Url(param)) as CompactTouch
    if (!compact?.c) return

    const touch: AttributionTouch = {
      channel: compact.c,
      source: compact.s ?? null,
      medium: compact.m ?? null,
      campaign: compact.p ?? null,
      content: null,
      term: null,
      clickId: null,
      referrer: null,
      referrerHost: null,
      landingPath: compact.l ?? null,
      at: new Date().toISOString(),
    }
    writeStored({ first: touch, last: touch })
  } catch {
    // error-reporting: log-only — probes a value that may not be JSON; the
    // fallback below handles it
    // Malformed param — ignore.
  }
}
