/**
 * How often a published post's metrics actually get re-read.
 *
 * The cron ticks every 6 hours, but that is NOT the answer to "when will these
 * numbers move". Posts are age-tiered, so a 6-hourly tick refreshes a two-day-old
 * post every time and a three-week-old post once every three days. Telling a
 * reader "syncs every 6 hours" is therefore true only for the freshest posts and
 * a lie for most of them.
 *
 * Lives in its own module, with no `firebase-admin` import, because the client
 * needs the same rule to caption the Performance card. `metrics-refresh-service`
 * imports `REFRESH_TIERS` from here rather than declaring its own — the two
 * disagreeing would put a promise on screen the cron does not keep, which is
 * exactly the class of bug this file exists to prevent.
 */

/**
 * Age bands, in order. First match wins.
 *
 * Polling every post every 6 hours for 30 days spends most of the reads on
 * posts that have stopped moving, which matters because
 * LinkedIn personal posts cost 4 requests per fetch against a ~500/day quota
 * that the on-demand MCP refresh tool competes for.
 *
 * Thresholds sit slightly under their nominal cadence so a tick that runs a few
 * minutes late does not skip a whole period.
 */
export const REFRESH_TIERS: Array<{ maxAgeDays: number; minIntervalMs: number }> = [
  { maxAgeDays: 2, minIntervalMs: 0 },                          // every tick (4x/day)
  { maxAgeDays: 7, minIntervalMs: 20 * 60 * 60 * 1000 },        // ~daily
  { maxAgeDays: Infinity, minIntervalMs: 68 * 60 * 60 * 1000 }, // ~every 3 days
]

/**
 * How far back the cron's query reaches. Past this, a post leaves the working
 * set entirely and its counters freeze for good — which is a different fact
 * from "it is refreshed slowly", and the one that explains a total that never
 * moves again.
 */
export const METRICS_MAX_AGE_DAYS = 30

export type RefreshCadence = 'sixHourly' | 'daily' | 'everyThreeDays' | 'ended'

/**
 * What a reader can expect for THIS post, right now.
 *
 * Returns null when the post has no publish date, because then there is no age
 * to band it by and any cadence claim would be invented.
 */
export function refreshCadence(
  publishedAt: Date | null | undefined,
  now: Date = new Date()
): RefreshCadence | null {
  if (!publishedAt) return null

  const ageDays = (now.getTime() - publishedAt.getTime()) / 86_400_000
  if (ageDays >= METRICS_MAX_AGE_DAYS) return 'ended'

  const tier = REFRESH_TIERS.find((t) => ageDays < t.maxAgeDays) ?? REFRESH_TIERS[REFRESH_TIERS.length - 1]
  if (tier.minIntervalMs === 0) return 'sixHourly'
  if (tier.minIntervalMs <= 24 * 60 * 60 * 1000) return 'daily'
  return 'everyThreeDays'
}
