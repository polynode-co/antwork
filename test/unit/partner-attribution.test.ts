/**
 * Partner attribution (#3401): a partner link attributes a signup made within
 * 90 days of the first click, once, never to the partner themselves, never
 * over a customer referral, and a partner code at Checkout attributes an
 * account nobody has yet.
 */
import { PartnerFirestore } from '../utils/partner-firestore'

let db: PartnerFirestore
const capture = jest.fn()
jest.mock('@/lib/server-analytics', () => ({ captureServer: (...a: unknown[]) => capture(...a) }))
jest.mock('firebase-admin/firestore', () => ({
  ...jest.requireActual('firebase-admin/firestore'),
  FieldValue: { serverTimestamp: () => 'now', increment: (n: number) => ({ __increment: n }) },
}))
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => db }))

import {
  PARTNER_WINDOW_DAYS,
  encodePartnerCookie,
  normalizePartnerSlug,
  parsePartnerCookie,
  partnerCodeField,
  partnerCodeFromSession,
  partnerProps,
} from '@/lib/partners/partner-code'
import { attributePartnerAtCheckout, recordPartnerSignup } from '@/lib/partners/attribution'

const DAY = 86_400_000
const NOW = Date.UTC(2026, 10, 25, 12)
const PARTNER = 'PartnerUid0123456789abcd'
const REFERRER = 'RefererUid0123456789abcd'
const NEW_USER = 'NewUserUid0123456789abcd'

beforeEach(() => {
  db = new PartnerFirestore()
  db.seed('partners', 'maker-jane', { slug: 'maker-jane', uid: PARTNER, active: true, clicks: 0 })
  db.seed('users', PARTNER, { email: 'partner@example.com', partner: { slug: 'maker-jane' } })
  db.seed('users', REFERRER, { email: 'referrer@example.com' })
  db.seed('users', NEW_USER, { email: 'new@example.com' }, NOW - 60_000)
  capture.mockReset()
})

describe('the link and its 90-day window', () => {
  it('reads a slug from a link or a typed code, and nothing else', () => {
    expect(normalizePartnerSlug('  Maker-Jane ')).toBe('maker-jane')
    expect(normalizePartnerSlug('a')).toBeNull()
    expect(normalizePartnerSlug('bad slug')).toBeNull()
    expect(normalizePartnerSlug('-dash')).toBeNull()
    expect(normalizePartnerSlug('two--dashes')).toBeNull()
    expect(normalizePartnerSlug(42)).toBeNull()
  })

  it('keeps a click for 90 days, then forgets it', () => {
    const clicked = NOW - 10 * DAY
    expect(parsePartnerCookie(encodePartnerCookie('maker-jane', clicked), NOW)).toEqual({
      slug: 'maker-jane',
      clickedAtMs: Math.floor(clicked / 1000) * 1000,
    })
    expect(parsePartnerCookie(encodePartnerCookie('maker-jane', NOW - (PARTNER_WINDOW_DAYS - 1) * DAY), NOW)).not.toBeNull()
    expect(parsePartnerCookie(encodePartnerCookie('maker-jane', NOW - (PARTNER_WINDOW_DAYS + 1) * DAY), NOW)).toBeNull()
    // A click from the future is a forged cookie.
    expect(parsePartnerCookie(encodePartnerCookie('maker-jane', NOW + DAY), NOW)).toBeNull()
    expect(parsePartnerCookie('garbage', NOW)).toBeNull()
  })

  it('attributes a signup from a click in the window, once, and says so on the person', async () => {
    const cookie = encodePartnerCookie('maker-jane', NOW - 30 * DAY)
    expect(await recordPartnerSignup(NEW_USER, { cookie, nowMs: NOW })).toBe('maker-jane')
    expect(db.read('users', NEW_USER)?.partnerReferral).toMatchObject({ slug: 'maker-jane', partnerUid: PARTNER, source: 'link' })
    expect(capture).toHaveBeenCalledWith(NEW_USER, 'partner_attributed', { partner: 'maker-jane', source: 'link' }, { set: { partner: 'maker-jane' } })
    expect(partnerProps(db.read('users', NEW_USER))).toEqual({ partner: 'maker-jane' })

    db.seed('partners', 'other-one', { slug: 'other-one', uid: REFERRER, active: true })
    expect(await recordPartnerSignup(NEW_USER, { cookie: encodePartnerCookie('other-one', NOW), nowMs: NOW })).toBeNull()
    expect((db.read('users', NEW_USER)?.partnerReferral as { slug: string }).slug).toBe('maker-jane')
  })

  it('ignores a click older than 90 days, but takes this visit’s own link', async () => {
    const stale = encodePartnerCookie('maker-jane', NOW - 91 * DAY)
    expect(await recordPartnerSignup(NEW_USER, { cookie: stale, nowMs: NOW })).toBeNull()
    expect(await recordPartnerSignup(NEW_USER, { landingUrl: 'https://antwork.io/pricing?via=maker-jane', nowMs: NOW })).toBe('maker-jane')
  })

  it('first touch: the cookie’s click wins over a later link on the first page', async () => {
    db.seed('partners', 'other-one', { slug: 'other-one', uid: REFERRER, active: true })
    const cookie = encodePartnerCookie('maker-jane', NOW - 5 * DAY)
    expect(await recordPartnerSignup(NEW_USER, { cookie, landingUrl: '/?via=other-one', nowMs: NOW })).toBe('maker-jane')
  })

  it('never attributes the partner to themselves, an unknown or inactive partner, or an old account', async () => {
    db.seed('users', PARTNER, { email: 'partner@example.com' }, NOW - 60_000)
    expect(await recordPartnerSignup(PARTNER, { landingUrl: '/?via=maker-jane', nowMs: NOW })).toBeNull()
    expect(await recordPartnerSignup(NEW_USER, { landingUrl: '/?via=nobody-here', nowMs: NOW })).toBeNull()
    db.seed('partners', 'maker-jane', { slug: 'maker-jane', uid: PARTNER, active: false })
    expect(await recordPartnerSignup(NEW_USER, { landingUrl: '/?via=maker-jane', nowMs: NOW })).toBeNull()
    db.seed('partners', 'maker-jane', { slug: 'maker-jane', uid: PARTNER, active: true })
    db.seed('users', NEW_USER, { email: 'new@example.com' }, NOW - 3 * DAY)
    expect(await recordPartnerSignup(NEW_USER, { landingUrl: '/?via=maker-jane', nowMs: NOW })).toBeNull()
    expect(capture).not.toHaveBeenCalled()
  })
})

describe('precedence: a customer referral keeps its signup', () => {
  it('a ?ref= on the same first page wins', async () => {
    const landingUrl = `https://antwork.io/?ref=${REFERRER}&via=maker-jane`
    expect(await recordPartnerSignup(NEW_USER, { landingUrl, nowMs: NOW })).toBeNull()
    expect(db.read('users', NEW_USER)?.partnerReferral).toBeUndefined()
  })

  it('an account already referred by a customer stays theirs, at signup and at Checkout', async () => {
    db.seed('users', NEW_USER, { email: 'new@example.com', referredBy: REFERRER }, NOW - 60_000)
    const cookie = encodePartnerCookie('maker-jane', NOW - DAY)
    expect(await recordPartnerSignup(NEW_USER, { cookie, nowMs: NOW })).toBeNull()
    expect(await attributePartnerAtCheckout(NEW_USER, 'maker-jane')).toBeNull()
    expect(partnerCodeField(db.read('users', NEW_USER), 'en')).toBeNull()
  })
})

describe('the partner code at Checkout', () => {
  it('offers the field only to an account nobody has yet, in its language', () => {
    expect(partnerCodeField({}, 'es')?.label.custom).toBe('Código de partner')
    expect(partnerCodeField({ partnerReferral: { slug: 'x' } }, 'en')).toBeNull()
    expect(partnerCodeField({ partner: { slug: 'x' } }, 'en')).toBeNull()
  })

  it('reads the typed code back from the completed session', () => {
    expect(partnerCodeFromSession({ custom_fields: [{ key: 'partner_code', text: { value: ' Maker-Jane ' } }] })).toBe('Maker-Jane')
    expect(partnerCodeFromSession({ custom_fields: [{ key: 'partner_code', text: { value: null } }] })).toBeNull()
    expect(partnerCodeFromSession({})).toBeNull()
  })

  it('attributes the account to the code’s partner, but not to its own partner account or a wrong code', async () => {
    db.seed('users', NEW_USER, { email: 'new@example.com' }, NOW - 40 * DAY)
    expect(await attributePartnerAtCheckout(NEW_USER, 'no-such-code')).toBeNull()
    expect(await attributePartnerAtCheckout(PARTNER, 'maker-jane')).toBeNull()
    expect(await attributePartnerAtCheckout(NEW_USER, 'MAKER-JANE')).toEqual({ slug: 'maker-jane', uid: PARTNER })
    expect(db.read('users', NEW_USER)?.partnerReferral).toMatchObject({ source: 'checkout_code', partnerUid: PARTNER })
  })
})
