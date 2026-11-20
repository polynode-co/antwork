/**
 * An account's own posting rules: what is accepted, how they are stored, and
 * the time-zone arithmetic the weekly slots run on (`posting-settings.ts`).
 */
import {
  applyPostingPatch,
  parsePostingSettings,
  slotInstants,
  validatePostingPatch,
  zonedTimeToUtc,
} from '@/lib/posts/posting-settings'

describe('validatePostingPatch', () => {
  it('accepts each field and null to clear it', () => {
    const r = validatePostingPatch(
      { maxPostsPerDay: 4, minGapMinutes: 45, timezone: 'Europe/Madrid', slots: [{ day: 5, time: '09:00' }, { day: 1, time: '19:30' }] },
      15,
    )
    expect(r).toEqual({
      ok: true,
      patch: { maxPostsPerDay: 4, minGapMinutes: 45, timezone: 'Europe/Madrid', slots: [{ day: 1, time: '19:30' }, { day: 5, time: '09:00' }] },
    })
    expect(validatePostingPatch({ maxPostsPerDay: null, slots: [] }, 15)).toEqual({ ok: true, patch: { maxPostsPerDay: null, slots: null } })
  })

  it.each([
    [{ maxPostsPerDay: 16 }, 'at most 15'],
    [{ maxPostsPerDay: 0 }, 'at least 1'],
    [{ minGapMinutes: 1441 }, '1 to 1440'],
    [{ timezone: 'Mars/Olympus' }, 'IANA'],
    [{ slots: [{ day: 8, time: '09:00' }] }, 'day 1 (Monday)'],
    [{ slots: [{ day: 1, time: '9:00' }] }, 'HH:MM'],
    [{ cadence: 3 }, 'Unknown posting setting'],
  ])('refuses %j', (input, words) => {
    const r = validatePostingPatch(input, 15)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.message).toContain(words)
  })

  it('applies a patch onto what is stored, and an empty result clears it', () => {
    const stored = parsePostingSettings({ maxPostsPerDay: 4, slots: [{ day: 1, time: '09:00' }] })
    expect(applyPostingPatch(stored, { minGapMinutes: 30 })).toEqual({ maxPostsPerDay: 4, minGapMinutes: 30, slots: [{ day: 1, time: '09:00' }] })
    expect(applyPostingPatch(stored, { maxPostsPerDay: null, slots: null })).toBeNull()
  })

  // #3144: `update_workspace(account_posting={id: null})`, an AI removing one account's rules.
  it('takes null in place of the object as "remove every rule"', () => {
    const checked = validatePostingPatch(null, 15)
    if (!checked.ok) throw new Error(checked.message)
    const stored = parsePostingSettings({ maxPostsPerDay: 4, minGapMinutes: 30, timezone: 'Europe/Madrid', slots: [{ day: 1, time: '09:00' }] })
    expect(applyPostingPatch(stored, checked.patch)).toBeNull()
    // Anything else that is not an object is still refused.
    for (const input of [undefined, 'none', 0, []]) expect(validatePostingPatch(input, 15).ok).toBe(false)
  })

  it('reads a stored map leniently, dropping what is malformed', () => {
    expect(parsePostingSettings({ maxPostsPerDay: 'four', slots: [{ day: 1, time: '09:00' }, { day: 9 }], timezone: 'Nope/Nope' })).toEqual({
      slots: [{ day: 1, time: '09:00' }],
    })
    expect(parsePostingSettings(undefined)).toBeNull()
  })
})

describe('zonedTimeToUtc', () => {
  it('reads a wall time in summer and winter time', () => {
    expect(new Date(zonedTimeToUtc(2026, 7, 1, 9, 0, 'Europe/Madrid')).toISOString()).toBe('2026-07-01T07:00:00.000Z')
    expect(new Date(zonedTimeToUtc(2026, 12, 1, 9, 0, 'Europe/Madrid')).toISOString()).toBe('2026-12-01T08:00:00.000Z')
    expect(new Date(zonedTimeToUtc(2026, 12, 1, 9, 0, 'America/Los_Angeles')).toISOString()).toBe('2026-12-01T17:00:00.000Z')
  })

  it('moves a time skipped by spring-forward to after the jump, and takes the first of a repeated hour', () => {
    // Madrid, 2026-03-29: 02:00 -> 03:00. 02:30 does not exist.
    expect(new Date(zonedTimeToUtc(2026, 3, 29, 2, 30, 'Europe/Madrid')).toISOString()).toBe('2026-03-29T01:30:00.000Z')
    // Madrid, 2026-10-25: 03:00 -> 02:00. 02:30 happens twice; the first is CEST.
    expect(new Date(zonedTimeToUtc(2026, 10, 25, 2, 30, 'Europe/Madrid')).toISOString()).toBe('2026-10-25T00:30:00.000Z')
  })
})

describe('slotInstants', () => {
  it('keeps the local time across a DST change and maps ISO weekdays', () => {
    // Sundays 10:00 Madrid, either side of 2026-10-25.
    const from = Date.parse('2026-10-17T00:00:00Z')
    const until = Date.parse('2026-11-02T00:00:00Z')
    const got = slotInstants([{ day: 7, time: '10:00' }], 'Europe/Madrid', from, until).map((s) => new Date(s.at).toISOString())
    expect(got).toEqual(['2026-10-18T08:00:00.000Z', '2026-10-25T09:00:00.000Z', '2026-11-01T09:00:00.000Z'])
  })

  it('excludes `from` itself and orders several slots a day', () => {
    const from = Date.parse('2026-10-15T09:00:00Z')
    const got = slotInstants([{ day: 4, time: '18:00' }, { day: 4, time: '09:00' }], 'UTC', from, from + 24 * 3600_000)
    expect(got.map((s) => s.slot.time)).toEqual(['18:00'])
  })
})
