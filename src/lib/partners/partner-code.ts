/**
 * The partner program's fixed rules (#3401, decided 2026-11-25), shared by
 * the browser and the server.
 *
 * A partner is an account an admin made one (`partners/{slug}` plus
 * `users/{uid}.partner`). Their link is any page with `?via=<slug>`; their code
 * is the same slug, typed at Checkout. A signup that arrives through either is
 * attributed to them once (`users/{uid}.partnerReferral`), and every payment
 * that customer makes earns them 30% of what was paid net of tax, as cash owed
 * (the ledger in `ledger.ts`), never as account credit. Payouts are made by
 * hand; the app only records them.
 */

/** What a partner earns of each payment, net of tax and refunds. */
export const PARTNER_SHARE = 0.3

/** A link click attributes a signup made up to this many days later. */
export const PARTNER_WINDOW_DAYS = 90

/** An earning is held this many days after the payment, then it is payable. */
export const PARTNER_HOLD_DAYS = 60

const DAY_MS = 86_400_000

/** First-party cookie the click route sets: `<slug>.<click time in seconds>`. Holds no identifier. */
export const PARTNER_COOKIE = 'aw_partner'
export const PARTNER_COOKIE_MAX_AGE_S = PARTNER_WINDOW_DAYS * 86_400

/** 3 to 32 characters: lowercase letters, digits and inner hyphens. */
const SLUG = /^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$/

/** The slug a link or a typed code names, or null. Case and surrounding space are ignored. */
export function normalizePartnerSlug(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const slug = raw.trim().toLowerCase()
  return SLUG.test(slug) && !slug.includes('--') ? slug : null
}

/** The `?via=` of a URL (absolute or a path), or null. */
export function partnerSlugFromUrl(url: string | undefined): string | null {
  if (!url) return null
  try {
    return normalizePartnerSlug(new URL(url, 'https://antwork.io').searchParams.get('via'))
  } catch {
    // error-reporting: log-only — an unparseable URL names no partner.
    return null
  }
}

export function encodePartnerCookie(slug: string, clickedAtMs: number): string {
  return `${slug}.${Math.floor(clickedAtMs / 1000)}`
}

/**
 * The click a cookie records, if it is still inside the 90-day window. A click
 * dated in the future (a clock or a forged value) counts as no click.
 */
export function parsePartnerCookie(
  value: string | undefined,
  nowMs: number
): { slug: string; clickedAtMs: number } | null {
  if (!value) return null
  const dot = value.lastIndexOf('.')
  if (dot <= 0) return null
  const slug = normalizePartnerSlug(value.slice(0, dot))
  const seconds = Number(value.slice(dot + 1))
  if (!slug || !Number.isInteger(seconds)) return null
  const clickedAtMs = seconds * 1000
  if (clickedAtMs > nowMs + 60_000 || nowMs - clickedAtMs > PARTNER_WINDOW_DAYS * DAY_MS) return null
  return { slug, clickedAtMs }
}

/** When an earning from a payment at `paidAtMs` becomes payable. */
export function payableAtFor(paidAtMs: number): number {
  return paidAtMs + PARTNER_HOLD_DAYS * DAY_MS
}

/** The Checkout field a partner code is typed in (`custom_fields`). */
export const PARTNER_CODE_FIELD = 'partner_code'

/**
 * The optional "Partner code" field for Stripe Checkout, or null when the
 * account is already somebody's (a partner's, a referrer's) or is a partner.
 */
export function partnerCodeField(
  user: Record<string, unknown> | undefined,
  locale: 'en' | 'es'
): { key: string; label: { type: 'custom'; custom: string }; type: 'text'; optional: true; text: { maximum_length: number } } | null {
  if (user?.partnerReferral || user?.referredBy || user?.partner) return null
  return {
    key: PARTNER_CODE_FIELD,
    label: { type: 'custom', custom: locale === 'es' ? 'Código de partner' : 'Partner code' },
    type: 'text',
    optional: true,
    text: { maximum_length: 32 },
  }
}

/** The code typed in that field on a completed Checkout Session, if any. */
export function partnerCodeFromSession(session: { custom_fields?: Array<{ key: string; text?: { value?: string | null } | null }> | null }): string | null {
  const value = session.custom_fields?.find((f) => f.key === PARTNER_CODE_FIELD)?.text?.value
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

/**
 * `partner` for a billing event (`sign_up`, `trial_started`,
 * `pro_checkout_started`, `pro_subscribed`): the slug the account is
 * attributed to, from its user document.
 */
export function partnerProps(user: Record<string, unknown> | undefined | null): { partner?: string } {
  const referral = user?.partnerReferral as { slug?: unknown } | undefined
  return typeof referral?.slug === 'string' ? { partner: referral.slug } : {}
}
