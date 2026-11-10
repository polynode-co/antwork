/**
 * Referral tracking (decided 2026-11-10): `?ref=<uid>` on the first page credits
 * the referrer once, never the user themselves, and only a real account.
 */
const users: Record<string, Record<string, unknown>> = {}
const capture = jest.fn()
jest.mock('@/lib/server-analytics', () => ({ captureServer: (...a: unknown[]) => capture(...a) }))
jest.mock('firebase-admin/firestore', () => ({ FieldValue: { serverTimestamp: () => 'now' } }))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => {
    const doc = (id: string) => ({
      id,
      get: async () => ({ exists: id in users, get: (k: string) => users[id]?.[k] }),
    })
    return {
      collection: () => ({ doc }),
      runTransaction: async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          get: async (ref: { id: string }) => ({ exists: ref.id in users, get: (k: string) => users[ref.id]?.[k] }),
          update: (ref: { id: string }, data: Record<string, unknown>) => Object.assign(users[ref.id], data),
        }),
    }
  },
}))

import { recordReferral, referrerIdFromLanding } from '@/lib/referrals/record-referral'

const REFERRER = 'RefererUid0123456789abcd'
const NEW_USER = 'NewUserUid0123456789abcd'

beforeEach(() => {
  for (const k of Object.keys(users)) delete users[k]
  users[REFERRER] = {}
  users[NEW_USER] = {}
  capture.mockReset()
})

it('reads the referrer from the first page, and nothing else', () => {
  expect(referrerIdFromLanding(`https://antwork.io/?ref=${REFERRER}&utm_source=x`)).toBe(REFERRER)
  expect(referrerIdFromLanding('/pricing?ref=short')).toBeNull()
  expect(referrerIdFromLanding('https://antwork.io/')).toBeNull()
  expect(referrerIdFromLanding(undefined)).toBeNull()
})

it('credits the referrer once and tells PostHog', async () => {
  expect(await recordReferral(NEW_USER, `https://antwork.io/?ref=${REFERRER}`)).toBe(REFERRER)
  expect(users[NEW_USER]).toMatchObject({ referredBy: REFERRER })
  expect(capture).toHaveBeenCalledWith(REFERRER, 'referral_signup', { referred_user_id: NEW_USER })
  // A second signup call never moves it.
  users['OtherUid0123456789abcdef'] = {}
  expect(await recordReferral(NEW_USER, 'https://antwork.io/?ref=OtherUid0123456789abcdef')).toBeNull()
  expect(users[NEW_USER].referredBy).toBe(REFERRER)
})

it('ignores self-referral and unknown referrers', async () => {
  expect(await recordReferral(NEW_USER, `https://antwork.io/?ref=${NEW_USER}`)).toBeNull()
  expect(await recordReferral(NEW_USER, 'https://antwork.io/?ref=GhostUid0123456789abcdef')).toBeNull()
  expect(users[NEW_USER].referredBy).toBeUndefined()
  expect(capture).not.toHaveBeenCalled()
})
