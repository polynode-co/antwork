/**
 * An X thread chain of N posts is N X posts for the account's daily cap, and
 * one post for the gap between posts (#2722). Its parts are set through the
 * same `platform_options` / API `options` table as every other setting.
 */
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => ({}) }))

import { capRuleBroken, dailyCapFor } from '@/lib/posts/daily-cap'
import { normalizePlatformOptions } from '@/lib/posts/draft-input'

const HOUR = 60 * 60 * 1000
const AT = Date.parse('2026-11-12T12:00:00Z')
const rules = { platform: 'x', tier: 'paid' as const, posting: null }

describe('daily cap', () => {
  const cap = dailyCapFor('x', 'paid')

  it('a chain needs a slot for every post', () => {
    const times = Array<number>(cap - 3).fill(AT - 2 * HOUR)
    expect(capRuleBroken(times, AT, rules, 3)).toBeNull()
    expect(capRuleBroken(times, AT, rules, 4)?.platformSide).toBe('before')
  })

  it('is one post for the gap: its replies never crowd each other', () => {
    const withGap = { ...rules, posting: { minGapMinutes: 30 } }
    expect(capRuleBroken([], AT, withGap, 5)).toBeNull()
    expect(capRuleBroken([AT - 10 * 60 * 1000], AT, withGap, 5)?.gapHit).toBe(true)
  })
})

describe('setting the parts', () => {
  it('takes a list of replies for X, trimmed, blanks dropped', () => {
    expect(normalizePlatformOptions('x', { threadParts: [' Two ', '', 'Three'] }, { caller: 'mcp' })).toEqual({
      patch: { threadParts: ['Two', 'Three'] },
    })
  })

  it('clears with an empty list', () => {
    expect(normalizePlatformOptions('x', { threadParts: [] }, { caller: 'mcp' })).toEqual({ patch: { threadParts: null } })
  })

  it('refuses a part over 280, naming it', () => {
    const out = normalizePlatformOptions('x', { threadParts: ['ok', 'y'.repeat(281)] }, { caller: 'mcp' })
    expect(out).toEqual({ error: 'Part 3 of the thread is 281 characters. X allows 280. Shorten it.', code: 'invalid_thread' })
  })

  it('refuses links in more than one reply', () => {
    const out = normalizePlatformOptions('x', { threadParts: ['a.co/1', 'b.io/2'] }, { caller: 'api' })
    expect(out).toMatchObject({ error: 'invalid_option', problems: [{ field: 'threadParts' }] })
  })

  it('refuses something that is not a list', () => {
    expect(normalizePlatformOptions('x', { threadParts: 'Two' }, { caller: 'mcp' })).toEqual({
      error: 'threadParts must be a list of strings: the replies after the post, in order.',
    })
  })

  it('is not a setting on other platforms', () => {
    expect(normalizePlatformOptions('linkedin', { threadParts: ['Two'] }, { caller: 'api' })).toMatchObject({ error: 'invalid_option' })
  })
})
