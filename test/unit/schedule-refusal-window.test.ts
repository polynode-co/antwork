/**
 * `schedule_in_past` / `schedule_too_far` name the allowed window in the
 * account's own timezone, with a next step.
 */

const docs: Record<string, Record<string, unknown> | undefined> = {}
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => ({
      doc: (id: string) => ({
        get: async () => ({ exists: !!docs[`${name}/${id}`], data: () => docs[`${name}/${id}`] }),
      }),
    }),
  }),
}))
jest.mock('@/lib/billing/analytics-access', () => ({ ownerScheduleAheadDays: jest.fn(async () => 30) }))
jest.mock('@/lib/workspace-access', () => ({ workspaceBillingOwner: jest.fn(async () => 'u1') }))

import { inPastWindow, localLabel, refusalTimeZone, tooFarWindow } from '@/lib/posts/schedule-refusal-window'

const NOW = new Date('2026-11-09T14:42:10Z')

describe('schedule refusal window', () => {
  beforeEach(() => {
    for (const k of Object.keys(docs)) delete docs[k]
  })

  it("the account's timezone first, then the workspace's, then UTC", async () => {
    docs['workspaces/w1'] = { settings: { defaultPostingSchedule: { timezone: 'America/New_York' } } }
    expect(await refusalTimeZone('w1', 'a1')).toBe('America/New_York')
    docs['social_accounts/a1'] = { posting: { timezone: 'Europe/Madrid' } }
    expect(await refusalTimeZone('w1', 'a1')).toBe('Europe/Madrid')
    expect(await refusalTimeZone('w2', null)).toBe('UTC')
  })

  it('in the past: now in that zone, the earliest time, and the next step', () => {
    const out = inPastWindow(NOW, 'Europe/Madrid')
    expect(localLabel(NOW, 'Europe/Madrid')).toBe('2026-11-09 15:42')
    expect(out).toEqual(
      expect.objectContaining({ timezone: 'Europe/Madrid', nowLocal: '2026-11-09 15:42', earliestAt: '2026-11-09T14:44:00.000Z' }),
    )
    expect(out.nextStep).toContain('It is now 2026-11-09 15:42 in Europe/Madrid')
  })

  it('too far: the latest time accepted, in that zone', () => {
    const out = tooFarWindow(NOW, 'Europe/Madrid')
    expect(out.latestAtLocal).toBe('2026-12-09 15:42')
    expect(out.nextStep).toContain('before 2026-12-09 15:42 Europe/Madrid')
  })
})
