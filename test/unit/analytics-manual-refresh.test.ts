/**
 * The analytics page's "Updated … · Refresh" line and the refresh behind it.
 * Opening the page reads no network; a refresh re-reads the accounts on screen
 * and each then rests (15 minutes, LinkedIn an hour). X is never refreshed by
 * hand: it bills per read.
 */
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({ collection: () => ({}) }),
  getAdminStorage: () => ({ bucket: () => ({}) }),
}))

import { manualRefreshAllowed, manualRefreshAvailableAt, manualRefreshPostCap } from '@/lib/metrics/refresh-cadence'
import { manualRefreshVerdict } from '@/lib/services/metrics-refresh-service'
import { freshnessState, minutesUntil } from '@/lib/metrics/freshness-state'
import type { PerformanceAccount } from '@/lib/metrics/performance-core'

const now = Date.parse('2026-11-19T12:00:00Z')
const MIN = 60_000

describe('the rest between two refreshes', () => {
  it('is 15 minutes, and an hour on LinkedIn', () => {
    expect(manualRefreshAvailableAt('instagram', now - 14 * MIN, now)).toBe(now + MIN)
    expect(manualRefreshAvailableAt('instagram', now - 15 * MIN, now)).toBeNull()
    expect(manualRefreshAvailableAt('linkedin', now - 20 * MIN, now)).toBe(now + 40 * MIN)
    expect(manualRefreshAvailableAt('linkedin', now - 60 * MIN, now)).toBeNull()
  })

  it('is none for an account never refreshed', () => {
    expect(manualRefreshAvailableAt('tiktok', null, now)).toBeNull()
    expect(manualRefreshAvailableAt('tiktok', undefined, now)).toBeNull()
  })

  it('never offers X, and reads fewer LinkedIn posts', () => {
    expect(manualRefreshAllowed('x')).toBe(false)
    expect(manualRefreshAllowed('X')).toBe(false)
    expect(manualRefreshAllowed('instagram')).toBe(true)
    expect(manualRefreshPostCap('linkedin')).toBeLessThan(manualRefreshPostCap('instagram'))
  })
})

describe('manualRefreshVerdict', () => {
  it('goes for a healthy account that has rested', () => {
    expect(manualRefreshVerdict({ platform: 'instagram', tokenHealthStatus: 'healthy' }, now)).toEqual({ verdict: 'go', availableAt: null })
    expect(manualRefreshVerdict({ platform: 'instagram', metricsRefreshRequestedAt: new Date(now - 16 * MIN) }, now).verdict).toBe('go')
  })

  it('rests an account refreshed minutes ago, and says until when', () => {
    expect(manualRefreshVerdict({ platform: 'instagram', metricsRefreshRequestedAt: new Date(now - 5 * MIN) }, now)).toEqual({
      verdict: 'resting',
      availableAt: now + 10 * MIN,
    })
    // Firestore hands back a Timestamp.
    expect(manualRefreshVerdict({ platform: 'instagram', metricsRefreshRequestedAt: { toMillis: () => now - 5 * MIN } }, now).verdict).toBe('resting')
  })

  it('never reads X', () => {
    expect(manualRefreshVerdict({ platform: 'x' }, now).verdict).toBe('not_refreshable')
  })

  it('does not read, or rest, a dead connection', () => {
    expect(manualRefreshVerdict({ platform: 'threads', tokenHealthStatus: 'needs_reconnection' }, now)).toEqual({ verdict: 'needs_reconnect', availableAt: null })
    expect(manualRefreshVerdict({ platform: 'threads', tokenHealthStatus: 'expired' }, now).verdict).toBe('needs_reconnect')
  })
})

describe('freshnessState', () => {
  const account = (over: Partial<PerformanceAccount>): PerformanceAccount => ({
    id: 'a', platform: 'instagram', name: 'a', handle: '@a', isActive: true, postCount: 3,
    refresh: { allowed: true, availableAt: null },
    ...over,
  })
  const resting = (minutes: number) => ({ allowed: true, availableAt: new Date(now + minutes * MIN).toISOString() })

  it('offers Refresh when any account on screen can be read now', () => {
    expect(freshnessState([account({})], now)).toEqual({ kind: 'ready' })
    expect(freshnessState([account({ refresh: resting(10) }), account({ id: 'b' })], now)).toEqual({ kind: 'ready' })
  })

  it('rests until the first account is available again', () => {
    expect(freshnessState([account({ refresh: resting(10) }), account({ id: 'b', platform: 'linkedin', refresh: resting(40) })], now)).toEqual({
      kind: 'resting',
      until: now + 10 * MIN,
    })
    expect(minutesUntil(now + 10 * MIN, now)).toBe(10)
    expect(minutesUntil(now + 20_000, now)).toBe(1)
  })

  it('offers nothing when every account is X', () => {
    expect(freshnessState([account({ platform: 'x', refresh: { allowed: false, availableAt: null } })], now)).toEqual({ kind: 'xOnly' })
  })

  it('ignores X and dead connections next to an account that can be read', () => {
    const x = account({ id: 'x', platform: 'x', refresh: { allowed: false, availableAt: null } })
    const dead = account({ id: 'd', needsReconnect: true })
    expect(freshnessState([x, dead, account({})], now)).toEqual({ kind: 'ready' })
    expect(freshnessState([x, dead], now)).toEqual({ kind: 'none' })
  })

  it('treats an account from before this field as refreshable', () => {
    expect(freshnessState([account({ refresh: undefined })], now)).toEqual({ kind: 'ready' })
  })
})
