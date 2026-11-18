/**
 * The trial's end as the reader's clock shows it, in both languages, with
 * the zone named; UTC when nothing better is known.
 */
const zoned = (timezone?: string) => ({ data: () => ({ settings: timezone ? { defaultPostingSchedule: { timezone } } : {} }) })
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({
      doc: (id: string) => ({ get: async () => zoned(id === 'w' ? 'Europe/Madrid' : undefined) }),
      // The member workspaces of `bogota-user`: one without a zone, one with.
      where: (_f: string, _op: string, uid: string) => ({
        limit: () => ({
          get: async () => ({ docs: uid === 'bogota-user' ? [zoned(), zoned('America/Bogota')] : [] }),
        }),
      }),
    }),
  }),
}))

jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(), linkAnonymousVisitor: jest.fn() }))

import { isValidTimeZone, localMomentFacts, userTimeZone } from '@/lib/billing/trial-deadline'
import { signupTimeZoneStamp } from '@/lib/signup-event'

const END = Date.parse('2026-11-12T12:46:00Z')

it('prints the minute in the user\'s zone, named, in en and es', () => {
  expect(localMomentFacts('trial_end', END, 'Asia/Tashkent')).toEqual({
    trial_end_at_en: 'November 12 at 17:46 (Tashkent time)',
    trial_end_at_es: '12 de noviembre a las 17:46 (hora de Tashkent)',
    trial_end_time_zone: 'Asia/Tashkent',
  })
  expect(localMomentFacts('trial_end', END, 'America/New_York').trial_end_at_en).toBe('November 12 at 07:46 (New York time)')
})

it('falls back to UTC, and says UTC', () => {
  expect(localMomentFacts('trial_end', END, 'Not/AZone').trial_end_at_en).toBe('November 12 at 12:46 (UTC)')
  expect(localMomentFacts('trial_end', END, 'UTC').trial_end_at_es).toBe('12 de noviembre a las 12:46 (UTC)')
})

it("prefers the user's own zone, then the default workspace's, then UTC", async () => {
  expect(await userTimeZone({ timeZone: 'Asia/Tashkent', defaultWorkspaceId: 'w' })).toBe('Asia/Tashkent')
  expect(await userTimeZone({ timeZone: 'bogus', defaultWorkspaceId: 'w' })).toBe('Europe/Madrid')
  expect(await userTimeZone({})).toBe('UTC')
  expect(await userTimeZone({}, 'nobody')).toBe('UTC')
})

it('falls back to any of their workspaces when the default has no zone or there is no default', async () => {
  expect(await userTimeZone({}, 'bogota-user')).toBe('America/Bogota')
  expect(await userTimeZone({ defaultWorkspaceId: 'zoneless' }, 'bogota-user')).toBe('America/Bogota')
  expect(await userTimeZone({ defaultWorkspaceId: 'w' }, 'bogota-user')).toBe('Europe/Madrid')
  expect(isValidTimeZone('Europe/Madrid')).toBe(true)
  expect(isValidTimeZone('')).toBe(false)
})

describe('signup stamps the browser zone', () => {
  it('stamps a valid browser zone when the user has none', () => {
    expect(signupTimeZoneStamp({}, { timeZone: 'America/Bogota' })).toBe('America/Bogota')
    expect(signupTimeZoneStamp(undefined, { timeZone: 'America/Bogota' })).toBe('America/Bogota')
  })

  it('never overwrites a stored zone, and ignores a missing or bogus one', () => {
    expect(signupTimeZoneStamp({ timeZone: 'Europe/Madrid' }, { timeZone: 'America/Bogota' })).toBeNull()
    expect(signupTimeZoneStamp({}, { timeZone: 'Not/AZone' })).toBeNull()
    expect(signupTimeZoneStamp({}, {})).toBeNull()
    expect(signupTimeZoneStamp({}, undefined)).toBeNull()
  })
})
