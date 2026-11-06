/**
 * The trial's end as the reader's clock shows it, in both languages, with
 * the zone named; UTC when nothing better is known.
 */
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({
      doc: () => ({ get: async () => ({ data: () => ({ settings: { defaultPostingSchedule: { timezone: 'Europe/Madrid' } } }) }) }),
    }),
  }),
}))

import { isValidTimeZone, localMomentFacts, userTimeZone } from '@/lib/billing/trial-deadline'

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
  expect(isValidTimeZone('Europe/Madrid')).toBe(true)
  expect(isValidTimeZone('')).toBe(false)
})
