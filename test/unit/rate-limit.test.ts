/**
 * The limiter in front of the public contact endpoint.
 *
 * It is per-instance and in-memory by design — see `rate-limit.ts` for why a
 * Firestore counter would make a flood cheaper for the attacker and more
 * expensive for us. These tests pin the behaviour that decision rests on.
 */

import { __resetRateLimitForTests, callerIp, rateLimit } from '@/lib/rate-limit'

const WINDOW = 10_000

describe('rateLimit', () => {
  beforeEach(() => {
    __resetRateLimitForTests()
    jest.useRealTimers()
  })

  it('allows exactly the limit, then refuses', () => {
    expect(rateLimit('a', 3, WINDOW).allowed).toBe(true)
    expect(rateLimit('a', 3, WINDOW).allowed).toBe(true)
    expect(rateLimit('a', 3, WINDOW).allowed).toBe(true)
    expect(rateLimit('a', 3, WINDOW).allowed).toBe(false)
  })

  it('counts each key separately', () => {
    rateLimit('a', 1, WINDOW)
    expect(rateLimit('a', 1, WINDOW).allowed).toBe(false)
    // One caller spending its budget must not spend anyone else's.
    expect(rateLimit('b', 1, WINDOW).allowed).toBe(true)
  })

  it('reports the remaining budget', () => {
    expect(rateLimit('a', 3, WINDOW).remaining).toBe(2)
    expect(rateLimit('a', 3, WINDOW).remaining).toBe(1)
    expect(rateLimit('a', 3, WINDOW).remaining).toBe(0)
    expect(rateLimit('a', 3, WINDOW).remaining).toBe(0)
  })

  it('reopens once the window has passed', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-08-29T10:00:00Z'))
    expect(rateLimit('a', 1, WINDOW).allowed).toBe(true)
    expect(rateLimit('a', 1, WINDOW).allowed).toBe(false)

    jest.setSystemTime(new Date('2026-08-29T10:00:11Z'))
    expect(rateLimit('a', 1, WINDOW).allowed).toBe(true)
  })

  it('gives a Retry-After of at least one second', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-08-29T10:00:00Z'))
    rateLimit('a', 1, WINDOW)
    // 1ms before the window closes, `Retry-After: 0` would invite an instant
    // retry that is still refused.
    jest.setSystemTime(new Date('2026-08-29T10:00:09.999Z'))
    expect(rateLimit('a', 1, WINDOW).retryAfterSeconds).toBeGreaterThanOrEqual(1)
  })

  it('does not grow without bound as unique keys arrive', () => {
    // The map is the one thing an attacker controls the size of. 12k distinct
    // keys against a 10k cap must not leave 12k entries resident.
    for (let i = 0; i < 12_000; i++) rateLimit(`k${i}`, 1, WINDOW)
    // Nothing to assert directly without reaching inside, so assert the
    // consequence: the limiter still works after the eviction path has run.
    expect(rateLimit('fresh', 1, WINDOW).allowed).toBe(true)
  })
})

describe('callerIp', () => {
  it('takes the rightmost address that is not one of our or Google\'s hops', () => {
    const h = (v: string) => new Headers({ 'x-forwarded-for': v })
    // Real prd shape: client, then our LB's forwarding-rule IP.
    expect(callerIp(h('203.0.113.7, 35.244.176.104'))).toBe('203.0.113.7')
    // Google proxy and private hops after it are skipped too.
    expect(callerIp(h('203.0.113.7, 35.244.176.104, 35.191.10.4'))).toBe('203.0.113.7')
    expect(callerIp(h('203.0.113.7, 10.0.0.1, 10.0.0.2'))).toBe('203.0.113.7')
    // Domain-mapped dev: just the client.
    expect(callerIp(h('203.0.113.7'))).toBe('203.0.113.7')
  })

  it('ignores whatever the caller put at the front of the header', () => {
    // A forged first entry used to pick the rate-limit bucket.
    const h = new Headers({ 'x-forwarded-for': '6.6.6.6, 203.0.113.7, 35.244.176.104' })
    expect(callerIp(h)).toBe('203.0.113.7')
  })

  it('falls back to x-real-ip', () => {
    expect(callerIp(new Headers({ 'x-real-ip': '203.0.113.9' }))).toBe('203.0.113.9')
  })

  it('returns null when the caller cannot be identified', () => {
    // Must be null, not a constant: one shared bucket would let a single
    // unidentified caller lock out every other one.
    expect(callerIp(new Headers())).toBeNull()
  })
})

describe('releaseRateLimit', () => {
  it('gives one hit back to the current window, and nothing below zero', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { rateLimit, releaseRateLimit } = require('@/lib/rate-limit') as typeof import('@/lib/rate-limit')
    const key = `release-${Math.random()}`
    expect(rateLimit(key, 1, 60_000).allowed).toBe(true)
    expect(rateLimit(key, 1, 60_000).allowed).toBe(false)
    releaseRateLimit(key)
    releaseRateLimit(key)
    expect(rateLimit(key, 1, 60_000).allowed).toBe(true)
    releaseRateLimit('never-seen')
  })
})
