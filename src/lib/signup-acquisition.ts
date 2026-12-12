import { TIME_ZONE_COUNTRY } from './time-zone-country.generated'

/**
 * Where a signup came from, for the admin "New User Signup" email.
 *
 * The browser sends this with the signup (see `readSignupContext` in
 * `signup-context.ts`). The channel is PostHog's own first-touch record for
 * the browser, so the email and the person in PostHog tell the same story.
 *
 * The country is read from the browser's time zone, not the IP: the load
 * balancer adds no geo headers, and an IP lookup would mean a third-party
 * call per signup. A time zone names where the device's clock is set, which
 * a VPN does not change. The email says which it used.
 *
 * Everything here is client-supplied, so it is clamped and parsed, never
 * trusted: it only ever lands in an email to ourselves, as plain text.
 */
export interface SignupContext {
  referringDomain?: string
  landingUrl?: string
  utmSource?: string
  utmMedium?: string
  utmCampaign?: string
  utmContent?: string
  timeZone?: string
}

const MAX = 300
// A sign-in link's first page carries the consent URL two encodings deep, past
// character 300 (`signInLinkLanding`). Only its host and path are ever mailed.
const MAX_LANDING_URL = 2000

function clean(value: unknown, max = MAX): string | undefined {
  if (typeof value !== 'string') return undefined
  const v = value.replace(/[\r\n\t]+/g, ' ').trim().slice(0, max)
  return v || undefined
}

export function sanitizeSignupContext(raw: unknown): SignupContext {
  if (!raw || typeof raw !== 'object') return {}
  const o = raw as Record<string, unknown>
  return {
    referringDomain: clean(o.referringDomain),
    landingUrl: clean(o.landingUrl, MAX_LANDING_URL),
    utmSource: clean(o.utmSource),
    utmMedium: clean(o.utmMedium),
    utmCampaign: clean(o.utmCampaign),
    utmContent: clean(o.utmContent),
    timeZone: clean(o.timeZone),
  }
}

const EMAIL = ['mail.google.com', 'com.google.android.gm', 'outlook.live.com', 'outlook.office.com', 'mail.yahoo.com']
const AI = ['chatgpt.com', 'chat.openai.com', 'claude.ai', 'perplexity.ai', 'gemini.google.com', 'copilot.microsoft.com', 'chat.deepseek.com', 'grok.com']
const SEARCH = ['google.', 'bing.com', 'duckduckgo.com', 'search.brave.com', 'yahoo.', 'ecosia.org', 'yandex.', 'baidu.com', 'googlequicksearchbox']
const SOCIAL = ['linkedin', 'lnkd.in', 't.co', 'x.com', 'twitter.com', 'facebook.com', 'instagram.com', 'reddit.com', 'youtube.com', 'tiktok.com', 'threads.net', 'threads.com']

/**
 * `google.` matches any Google ccTLD; a bare word (`linkedin`) matches app ids
 * like `com.linkedin.android`; anything else is the domain or a subdomain of it,
 * so `t.co` does not match `microsoft.com`.
 */
function matches(domain: string, needles: string[]): boolean {
  return needles.some((n) => {
    if (n.endsWith('.')) return domain === n.slice(0, -1) || domain.startsWith(n) || domain.includes(`.${n}`)
    if (!n.includes('.')) return domain.split('.').includes(n)
    return domain === n || domain.endsWith(`.${n}`)
  })
}

/** What kind of site a referring domain is (already lowercased, no `www.`). */
export function referrerKind(domain: string): 'email' | 'ai' | 'search' | 'social' | 'referral' {
  if (matches(domain, EMAIL)) return 'email'
  if (matches(domain, AI)) return 'ai'
  if (matches(domain, SEARCH)) return 'search'
  if (matches(domain, SOCIAL)) return 'social'
  return 'referral'
}

/**
 * A first page that is our own sign-in email's link (`/verify-email`, then
 * `/auth/finish`). The browser that opens it has usually never seen us: the
 * person started on another device, or in a mail app's browser. Its referrer is
 * then the mail app (`com.google.android.gm`), which is not where they came
 * from. When the link was heading back to an AI client's consent screen, the
 * `client_name` on that URL is: ChatGPT and Claude on a phone land here.
 *
 * Returns null for any other first page; `client` is null when the link went
 * anywhere but a consent screen.
 */
function signInLinkLanding(landingUrl: string | undefined): { client: string | null } | null {
  if (!landingUrl) return null
  let url: URL
  try {
    url = new URL(landingUrl)
  } catch {
    // error-reporting: log-only — a malformed URL is classified by its referrer as before.
    return null
  }
  if (!/\/(verify-email|auth\/finish)\/?$/.test(url.pathname)) return null
  // The consent URL sits one or two links deep: continueUrl → /auth/finish?returnUrl= → /oauth/consent.
  let current = url
  for (let depth = 0; depth < 4; depth++) {
    if (/\/oauth\/consent\/?$/.test(current.pathname)) {
      return { client: clean(current.searchParams.get('client_name'))?.slice(0, 60) ?? null }
    }
    const next = current.searchParams.get('continueUrl') ?? current.searchParams.get('returnUrl')
    if (!next) break
    try {
      current = new URL(next, url.origin)
    } catch {
      // error-reporting: log-only — an unreadable hop just means no client name.
      break
    }
  }
  return { client: null }
}

/** One line: the kind of source, with the domain or campaign that proves it. */
export function describeChannel(ctx: SignupContext): string {
  if (ctx.utmSource) {
    const parts = [ctx.utmSource, ctx.utmMedium, ctx.utmCampaign].filter(Boolean)
    return `Campaign (utm: ${parts.join(' / ')})`
  }
  const domain = (ctx.referringDomain ?? '').toLowerCase().replace(/^www\./, '')
  const signIn = signInLinkLanding(ctx.landingUrl)
  if (signIn) {
    const opened = domain && domain !== '$direct' ? ` opened from ${domain}` : ''
    return signIn.client
      ? `AI assistant (${signIn.client} connector, signed in through the email link${opened})`
      : `Unknown (their first page was the sign-in email link${opened}, so they found us on another device or browser)`
  }
  if (!domain) return 'Not captured (analytics blocked or not loaded)'
  if (domain === '$direct') return 'Direct (no referrer)'
  if (domain === 'antwork.io' || domain.endsWith('.antwork.io')) {
    return 'Unknown (their first recorded page view already came from antwork.io)'
  }
  const label = { email: 'Email', ai: 'AI assistant', search: 'Search', social: 'Social', referral: 'Referral' }
  return `${label[referrerKind(domain)]} (${domain})`
}

/** The first page PostHog saw them on, without the query string noise. */
export function describeLanding(ctx: SignupContext): string | null {
  if (!ctx.landingUrl) return null
  try {
    const url = new URL(ctx.landingUrl)
    // The consent page URL carries a one-time OAuth code; never mail it around.
    return url.pathname.includes('/oauth/') ? `${url.host}${url.pathname}` : `${url.host}${url.pathname}${url.hash}`
  } catch {
    // error-reporting: log-only — a malformed URL just leaves the line out.
    return null
  }
}

export function countryForTimeZone(timeZone: string | undefined): { code: string; name: string } | null {
  if (!timeZone) return null
  const code = TIME_ZONE_COUNTRY[timeZone]
  if (!code) return null
  let name = code
  try {
    name = new Intl.DisplayNames(['en'], { type: 'region' }).of(code) ?? code
  } catch {
    // error-reporting: log-only — the code alone is still an answer.
  }
  return { code, name }
}

export function describeCountry(ctx: SignupContext): string {
  const country = countryForTimeZone(ctx.timeZone)
  if (country) return `${country.name} (from browser time zone ${ctx.timeZone})`
  return ctx.timeZone ? `Unknown (browser time zone ${ctx.timeZone})` : 'Not captured'
}

// A referral link's `ref` is a user id (`record-referral.ts`): never a channel label.
const REFERRAL_UID = /^[A-Za-z0-9]{20,40}$/
const REF_LABEL = /^[a-z0-9][a-z0-9_-]{0,39}$/

/**
 * The channel label of a first page's `?ref=` (`antwork.io/?ref=github` on the
 * repository's links), lowercased, or undefined. Only a short slug counts: a
 * referral link's user id, or anything else in that parameter, is not read as one.
 */
export function refLabel(landingUrl: string | undefined): string | undefined {
  if (!landingUrl) return undefined
  let raw: string | null
  try {
    raw = new URL(landingUrl, 'https://antwork.io').searchParams.get('ref')
  } catch {
    // error-reporting: log-only — an unparseable first page has no ref.
    return undefined
  }
  if (!raw || REFERRAL_UID.test(raw)) return undefined
  const label = raw.trim().toLowerCase()
  return REF_LABEL.test(label) ? label : undefined
}

/**
 * The `sign_up` event's source properties: UTM tags, the referring site, the
 * landing path (never its query, which can carry a one-time OAuth code) and
 * the landing page's `ref` label (`refLabel`).
 */
export function signupSource(source: SignupContext | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  if (!source) return out
  if (source.utmSource) out.utm_source = source.utmSource
  if (source.utmMedium) out.utm_medium = source.utmMedium
  if (source.utmCampaign) out.utm_campaign = source.utmCampaign
  if (source.utmContent) out.utm_content = source.utmContent
  if (source.referringDomain) out.referring_domain = source.referringDomain
  const ref = refLabel(source.landingUrl)
  if (ref) out.ref = ref
  if (source.landingUrl) {
    try {
      out.landing_path = new URL(source.landingUrl).pathname
    } catch {
      // error-reporting: log-only — an unparseable landing URL is just no landing path.
    }
  }
  return out
}
