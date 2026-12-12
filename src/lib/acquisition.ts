import { referrerKind, refLabel, type SignupContext } from './signup-acquisition'

/**
 * Where a new account came from, recorded by the server at sign-up (#3289).
 *
 * Stored once on `users/{uid}.acquisition`, sent on `sign_up`, and set on the
 * person as `acquisition_*` (first touch, `$set_once`) and `acquisition_last_*`
 * (the visit the sign-up happened in, `$set`). It exists because PostHog's own
 * `$initial_*` is missing for exactly the sign-ups worth knowing about: a
 * visitor who said no to the analytics cookie, and an account created inside
 * an AI client's connect flow, which never had a browser session at all.
 *
 * Nothing here needs consent. The browser keeps the visit's source in memory
 * and in the URLs it follows (`signup-context.ts`), never in a cookie or
 * storage; the server keeps the channel on the account it describes. No IP,
 * no query string, no full URL: a path and a domain, so a one-time OAuth code
 * or an email address on a link can never land here.
 *
 * The Python half, for an account created at the MCP token exchange, is
 * `ai_client_acquisition` in `agent-service/app/firestore/users.py`.
 */
export interface AcquisitionTouch {
  source: string
  medium: string
  campaign?: string
  content?: string
  referrer_domain?: string
  landing_path?: string
  /** The landing page's `?ref=` label (`refLabel`), e.g. `github`. */
  ref?: string
}

export interface Acquisition extends AcquisitionTouch {
  locale: string
  /** The visit the sign-up happened in, when it is not the first touch. */
  last_touch?: AcquisitionTouch
}

/** `medium` of an account created from an AI client's connect flow. */
export const AI_CLIENT_MEDIUM = 'ai_client'

const DIRECT = '(direct)'
const UNKNOWN = '(unknown)'
const NONE = '(none)'

const MEDIUM_BY_KIND = {
  email: 'email',
  ai: 'ai_referral',
  search: 'organic',
  social: 'social',
  referral: 'referral',
} as const

/**
 * The AI client as a stable source label, from its OAuth registration name:
 * "Claude" → `claude`, "ChatGPT" → `chatgpt`, "Claude Code" → `claude_code`.
 * The agent service makes the same label (`ai_client_source`), so one breakdown
 * covers accounts created by either half.
 */
export function aiClientSource(name: string | null | undefined): string | null {
  if (typeof name !== 'string') return null
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40)
    .replace(/_+$/, '')
  return slug || null
}

function landingPath(landingUrl: string | undefined): string | undefined {
  if (!landingUrl) return undefined
  try {
    return new URL(landingUrl).pathname.slice(0, 200) || undefined
  } catch {
    // error-reporting: log-only — an unparseable landing URL is just no landing path.
    return undefined
  }
}

function lower(value: string | undefined): string | undefined {
  const v = value?.trim().toLowerCase()
  return v || undefined
}

/** A first page that is our own sign-in email's link: where they came from is unknown. */
function isSignInLink(path: string | undefined): boolean {
  return !!path && /\/(verify-email|auth\/finish)\/?$/.test(path)
}

/**
 * One touch, from what the browser saw. UTM tags win; otherwise the referring
 * domain, classified the way the admin email classifies it.
 */
export function touchFromContext(ctx: SignupContext | undefined): AcquisitionTouch {
  const c = ctx ?? {}
  const domain = lower(c.referringDomain)?.replace(/^www\./, '')
  const path = landingPath(c.landingUrl)
  const base: Partial<AcquisitionTouch> = {
    ...(lower(c.utmCampaign) ? { campaign: lower(c.utmCampaign) } : {}),
    ...(lower(c.utmContent) ? { content: lower(c.utmContent) } : {}),
    ...(domain && domain !== '$direct' ? { referrer_domain: domain } : {}),
    ...(path ? { landing_path: path } : {}),
  }
  const ref = refLabel(c.landingUrl)
  if (ref) base.ref = ref
  const utmSource = lower(c.utmSource)
  if (utmSource) return { source: utmSource, medium: lower(c.utmMedium) ?? NONE, ...base }
  // A link we placed ourselves (`?ref=github` in the repository) names its
  // channel better than the referrer, which a browser may strip.
  if (ref) return { source: ref, medium: MEDIUM_BY_KIND.referral, ...base }
  if (isSignInLink(path) || !domain) return { source: UNKNOWN, medium: NONE, ...base }
  if (domain === '$direct') return { source: DIRECT, medium: NONE, ...base }
  if (domain === 'antwork.io' || domain.endsWith('.antwork.io')) return { source: UNKNOWN, medium: NONE, ...base }
  return { source: domain, medium: MEDIUM_BY_KIND[referrerKind(domain)], ...base }
}

function sameTouch(a: AcquisitionTouch, b: AcquisitionTouch): boolean {
  const keys: (keyof AcquisitionTouch)[] = ['source', 'medium', 'campaign', 'content', 'referrer_domain', 'landing_path', 'ref']
  return keys.every((k) => (a[k] ?? null) === (b[k] ?? null))
}

/**
 * The record for a web sign-up. `first` is the earliest touch the browser
 * knows (PostHog's stored first touch with the cookie, else this visit's, or
 * the one carried on the sign-in link); `last` is the visit the sign-up
 * happened in. A sign-up on an AI client's consent screen is that AI's,
 * whatever page they first saw.
 */
export function buildAcquisition(input: {
  first?: SignupContext
  last?: SignupContext
  aiClient?: string | null
  locale: string
}): Acquisition {
  const first = touchFromContext(input.first ?? input.last)
  const last = input.last ? touchFromContext(input.last) : first
  const ai = aiClientSource(input.aiClient)
  const head: AcquisitionTouch = ai ? { ...first, source: ai, medium: AI_CLIENT_MEDIUM } : first
  return {
    ...head,
    locale: input.locale,
    ...(sameTouch(first, last) ? {} : { last_touch: last }),
  }
}

/** The record for an account an AI client created, with no browser involved. */
export function aiClientAcquisition(clientName: string | null | undefined, locale: string): Acquisition {
  return { source: aiClientSource(clientName) ?? 'unknown_ai_client', medium: AI_CLIENT_MEDIUM, locale }
}

function prefixed(touch: AcquisitionTouch, prefix: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(touch)) {
    if (typeof v === 'string' && k !== 'last_touch') out[`${prefix}${k}`] = v
  }
  return out
}

/**
 * `acquisition_*` for the `sign_up` event and the person: first touch is
 * `$set_once` (a later sign-in never overwrites it), last touch `$set`.
 */
export function acquisitionProperties(a: Acquisition): {
  event: Record<string, string>
  setOnce: Record<string, string>
  set: Record<string, string>
} {
  const { last_touch, locale, ...first } = a
  const firstProps = { ...prefixed(first, 'acquisition_'), acquisition_locale: locale }
  const lastProps = prefixed(last_touch ?? first, 'acquisition_last_')
  return { event: { ...firstProps, ...lastProps }, setOnce: firstProps, set: lastProps }
}
