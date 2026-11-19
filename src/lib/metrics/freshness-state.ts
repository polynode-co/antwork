import type { PerformanceAccount } from './performance-core'

/**
 * What the freshness line shows, from the accounts on screen. Pure, for the
 * test. Opening the page reads no network; this line says how old the stored
 * numbers are and whether the reader may fetch new ones now
 * (`refresh-cadence.ts`, "The Refresh button").
 *
 *   xOnly      every account is X, which is never refreshed by hand
 *   ready      at least one account can be refreshed now
 *   resting    all refreshable accounts were refreshed too recently; `until`
 *              is when the first of them may be again
 *   none       no connected account that could be read
 */
export function freshnessState(
  accounts: PerformanceAccount[],
  now: number,
): { kind: 'xOnly' | 'ready' | 'none' } | { kind: 'resting'; until: number } {
  const active = accounts.filter((a) => a.isActive)
  if (active.length > 0 && active.every((a) => a.refresh?.allowed === false)) return { kind: 'xOnly' }
  const readable = active.filter((a) => a.refresh?.allowed !== false && !a.needsReconnect)
  if (readable.length === 0) return { kind: 'none' }
  const waits = readable.map((a) => (a.refresh?.availableAt ? Date.parse(a.refresh.availableAt) : 0))
  if (waits.some((at) => at <= now)) return { kind: 'ready' }
  return { kind: 'resting', until: Math.min(...waits) }
}

/** Whole minutes until `until`, at least 1. */
export function minutesUntil(until: number, now: number): number {
  return Math.max(1, Math.ceil((until - now) / 60_000))
}
