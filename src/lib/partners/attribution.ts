import { FieldValue, Timestamp } from 'firebase-admin/firestore'
import { getAdminDb } from '@/lib/firebase-admin'
import { captureServer } from '@/lib/server-analytics'
import { EVENTS } from '@/lib/events'
import { referrerIdFromLanding } from '@/lib/referrals/record-referral'
import { normalizePartnerSlug, parsePartnerCookie, partnerSlugFromUrl } from './partner-code'

/**
 * Which partner a customer came through (#3401), written once on
 * `users/{uid}.partnerReferral` and never moved.
 *
 * Two ways in:
 * - a link (`?via=<slug>`): at signup, the click the `aw_partner` cookie
 *   recorded in the last 90 days (`/api/partners/click`), else this visit's own
 *   first page, for a browser that kept no cookie;
 * - the code, typed at Checkout (`custom_fields.partner_code`), for an account
 *   that no link attributed.
 *
 * Never a self-referral (the partner's own account), and never over a customer
 * referral: a signup on a `?ref=` link, or an account already `referredBy`
 * someone, stays the referrer's (account credit, `lib/referrals/`).
 */

export interface PartnerRef {
  slug: string
  uid: string
}

export type PartnerReferral = {
  slug: string
  partnerUid: string
  source: 'link' | 'checkout_code'
  clickedAt?: Timestamp
  attributedAt: FieldValue | Timestamp
}

/** An account made a partner by an admin, still active. */
export async function getActivePartner(slug: string): Promise<PartnerRef | null> {
  const snap = await getAdminDb().collection('partners').doc(slug).get()
  const data = snap.data()
  if (!snap.exists || !data || data.active === false || typeof data.uid !== 'string') return null
  return { slug, uid: data.uid }
}

/** A signup only counts while the account is new: this route can be called again later. */
const SIGNUP_GRACE_MS = 24 * 3_600_000

async function landingIsCustomerReferral(userId: string, landingUrl: string | undefined): Promise<boolean> {
  const referrerId = referrerIdFromLanding(landingUrl)
  if (!referrerId || referrerId === userId) return false
  return (await getAdminDb().collection('users').doc(referrerId).get()).exists
}

async function attribute(
  userId: string,
  partner: PartnerRef,
  referral: Omit<PartnerReferral, 'slug' | 'partnerUid' | 'attributedAt'>,
  requireNewAccount: boolean,
  nowMs: number
): Promise<boolean> {
  const userRef = getAdminDb().collection('users').doc(userId)
  return getAdminDb().runTransaction(async (tx) => {
    const snap = await tx.get(userRef)
    if (!snap.exists) return false
    if (snap.get('partnerReferral') || snap.get('referredBy') || snap.get('partner')) return false
    const created = snap.createTime?.toMillis()
    if (requireNewAccount && (created === undefined || nowMs - created > SIGNUP_GRACE_MS)) return false
    const value: PartnerReferral = {
      slug: partner.slug,
      partnerUid: partner.uid,
      ...referral,
      attributedAt: FieldValue.serverTimestamp(),
    }
    tx.update(userRef, { partnerReferral: value })
    return true
  })
}

/**
 * At signup (`/api/user/send-welcome-email`, before `sign_up`, so the event can
 * carry `partner`). Returns the partner's slug when this call attributed the
 * account. Never throws: a signup must not fail because of a partner link.
 */
export async function recordPartnerSignup(
  userId: string,
  input: { cookie?: string; landingUrl?: string; nowMs?: number }
): Promise<string | null> {
  const nowMs = input.nowMs ?? Date.now()
  try {
    const click = parsePartnerCookie(input.cookie, nowMs)
    const slug = click?.slug ?? partnerSlugFromUrl(input.landingUrl)
    if (!slug) return null
    // A customer referral on the same first page wins.
    if (await landingIsCustomerReferral(userId, input.landingUrl)) return null
    const partner = await getActivePartner(slug)
    if (!partner || partner.uid === userId) return null
    const recorded = await attribute(
      userId,
      partner,
      { source: 'link', clickedAt: Timestamp.fromMillis(click?.clickedAtMs ?? nowMs) },
      true,
      nowMs
    )
    if (!recorded) return null
    await captureServer(userId, EVENTS.PARTNER_ATTRIBUTED, { partner: slug, source: 'link' }, { set: { partner: slug } })
    return slug
  } catch (error) {
    // error-reporting: log-only — the attribution is lost for this signup, the signup is not.
    console.warn('[partner] could not record the partner of a signup:', error)
    return null
  }
}

/**
 * The partner code typed at Checkout. Attributes an account no link or
 * referral already did; refuses an unknown code and the partner's own.
 * Throws only on a Firestore failure.
 */
export async function attributePartnerAtCheckout(userId: string, rawCode: unknown): Promise<PartnerRef | null> {
  const slug = normalizePartnerSlug(rawCode)
  if (!slug) return null
  const partner = await getActivePartner(slug)
  if (!partner || partner.uid === userId) return null
  if (!(await attribute(userId, partner, { source: 'checkout_code' }, false, Date.now()))) return null
  await captureServer(userId, EVENTS.PARTNER_ATTRIBUTED, { partner: slug, source: 'checkout_code' }, { set: { partner: slug } })
  return partner
}
