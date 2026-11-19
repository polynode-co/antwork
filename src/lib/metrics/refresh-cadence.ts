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
 * LinkedIn personal posts cost 4 requests per fetch against a ~500/day quota,
 * plus 5 more on the first read of each UTC day (reach, saves, link clicks,
 * follows, profile visits; see `linkedin/metrics.ts`).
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
 * The hours (UTC) the metrics cron ticks, every sixth hour on the hour, in Antwork's
 * `metrics_refresh` Cloud Scheduler job (the infrastructure
 * repo). Change both together.
 */
export const METRICS_CRON_HOURS_UTC: readonly number[] = [0, 6, 12, 18]

/** The next metrics tick strictly after `now`. */
export function nextMetricsRefresh(now: Date = new Date()): Date {
  for (let day = 0; day < 2; day++) {
    for (const hour of METRICS_CRON_HOURS_UTC) {
      const at = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + day, hour))
      if (at.getTime() > now.getTime()) return at
    }
  }
  throw new Error('unreachable: a tick falls within two days')
}

/**
 * How far back the cron's query reaches. Past this, a post leaves the working
 * set entirely and its counters freeze for good — which is a different fact
 * from "it is refreshed slowly", and the one that explains a total that never
 * moves again.
 */
export const METRICS_MAX_AGE_DAYS = 30

/**
 * The one exception to that freeze: a post whose platform has never let us
 * measure some field stays in the refresh until it does, up to this age.
 *
 * Instagram and Threads withhold views, reach, saves and shares from a token
 * without the insights permission. Those platforms report lifetime totals for
 * any media id, so a permission granted late can still fill an old post.
 * Without this, every post published before it was granted would show 0 views
 * forever, including a new user's Instagram posts from their
 * first week. A post leaves the moment every field is measured,
 * so once the permission is granted this costs one read per post.
 *
 * Only these two platforms: their gap is a pending permission that will be
 * granted. LinkedIn and X have real limits on old posts (X serves non-public
 * metrics for 30 days only), so retrying them past 30 days only burns quota.
 */
export const UNMEASURED_MAX_AGE_DAYS = 90
export const UNMEASURED_RETRY_PLATFORMS: readonly string[] = ['instagram', 'threads']

/**
 * X posts are read at these ages only, then never again, on every plan.
 *
 * X bills every post a read returns ($0.005 each, deduplicated within a UTC
 * day), so the age ladder above cost about 15 billable reads per X post. One
 * read at three days, when an X post has had nearly all the engagement it will
 * get, for free and paid accounts alike.
 */
export const X_CHECKPOINT_DAYS: readonly number[] = [3]

/**
 * Most X posts one metrics run reads. A run after a pause or backlog can find
 * every X post due at once; the newest are read first and the rest wait for the next run, 6 hours later.
 */
export const MAX_X_READS_PER_RUN = 60

/**
 * A live read when someone looks at a post (the post page, MCP `get_post`,
 * `GET /v1/posts/{id}`), on top of the schedule. The schedule answers "how old
 * can a number be when nobody is looking"; this answers "how old can it be when
 * someone is". Reads follow attention, so a post nobody opens costs nothing
 * extra, and a post someone watches is read at most once per floor.
 *
 * - `LIVE_READ_MIN_AGE_MS`: a network reports little in a post's first minutes.
 * - The floor is the shortest gap between two reads of one post, counted from
 *   the last read or the last attempt, so a failing read is not repeated on
 *   every view.
 * - LinkedIn: an hour, because a personal post costs 4 requests per read
 *   against a ~500/day quota (see REFRESH_TIERS).
 * - X is not here: it bills per read and keeps its checkpoints. The one read of
 *   a post nothing has read yet stays, for callers allowed to spend it.
 */
export const LIVE_READ_MIN_AGE_MS = 15 * 60_000
const LIVE_READ_FLOOR_MS = 15 * 60_000
const LIVE_READ_FLOORS_MS: Record<string, number> = { linkedin: 60 * 60_000 }

/** The shortest gap between two live reads of one post on `platform`. */
export function liveReadFloorMs(platform: string | undefined): number {
  return LIVE_READ_FLOORS_MS[(platform ?? '').toLowerCase()] ?? LIVE_READ_FLOOR_MS
}

/**
 * Extra reads in a post's first hours, queued when it publishes
 * (`queueEarlyReads`), on top of the schedule and the reads on view.
 *
 * A post's numbers move most right after it goes out, and the schedule's first
 * read could be six hours away. Three early reads per post
 * put the first numbers on screen 15 minutes after publishing, where a
 * tick every 3 hours would have cost three times as much, most of it on posts
 * a day or two old. LinkedIn takes all three (3 reads x 4 requests per post fit inside its
 * ~500 a day). X takes none: it bills per read.
 */
const EARLY_READ_DELAYS_SECONDS: readonly number[] = [15 * 60, 60 * 60, 3 * 60 * 60]

/** Seconds after publishing at which a post on `platform` is read early. */
export function earlyReadDelaysSeconds(platform: string | undefined): readonly number[] {
  return usesCheckpoints((platform ?? '').toLowerCase()) ? [] : EARLY_READ_DELAYS_SECONDS
}

/** An early read is skipped when something read the post this recently. */
export const EARLY_READ_SKIP_IF_READ_WITHIN_MS = 10 * 60_000

/**
 * The Refresh button on the analytics page (and `get_performance(refresh=true)`):
 * a reader asks for new numbers, and the accounts on screen are re-read.
 *
 * Opening the analytics page reads nothing: it shows stored numbers and their
 * age, so a page nobody refreshes costs no network reads. A refresh re-reads an
 * account's newest posts in the selected period (up to `manualRefreshPostCap`),
 * then that account rests for `liveReadFloorMs`: 15 minutes, LinkedIn an hour.
 * X is never refreshed by hand: it bills per read and keeps its checkpoints.
 */
const MANUAL_REFRESH_POST_CAP = 40
const MANUAL_REFRESH_POST_CAPS: Record<string, number> = { linkedin: 15 }

/** Most posts one refresh re-reads for an account on `platform`. */
export function manualRefreshPostCap(platform: string | undefined): number {
  return MANUAL_REFRESH_POST_CAPS[(platform ?? '').toLowerCase()] ?? MANUAL_REFRESH_POST_CAP
}

/** Whether an account on `platform` can be refreshed by hand at all. */
export function manualRefreshAllowed(platform: string | undefined): boolean {
  return !usesCheckpoints((platform ?? '').toLowerCase())
}

/**
 * When an account refreshed at `lastRequestedMs` may be refreshed again, in ms;
 * null when it may be now (never refreshed, or the rest is over).
 */
export function manualRefreshAvailableAt(
  platform: string | undefined,
  lastRequestedMs: number | null | undefined,
  now: number,
): number | null {
  if (!lastRequestedMs) return null
  const at = lastRequestedMs + liveReadFloorMs(platform)
  return at > now ? at : null
}

/** Whether a post's metrics follow the X checkpoints instead of the ladder. */
export function usesCheckpoints(platform: string | undefined): boolean {
  return platform === 'x'
}

/**
 * Due when the post has passed a checkpoint it has not been read at since.
 * Nothing before the first one: an unread post is NOT due until it is a day old.
 */
export function isCheckpointDue(
  publishedAt: Date | undefined,
  metricsUpdatedAt: Date | undefined,
  now: Date = new Date(),
): boolean {
  if (!publishedAt) return false
  for (const days of [...X_CHECKPOINT_DAYS].reverse()) {
    const at = publishedAt.getTime() + days * 86_400_000
    if (now.getTime() >= at) return !metricsUpdatedAt || metricsUpdatedAt.getTime() < at
  }
  return false
}

export type RefreshCadence = 'sixHourly' | 'daily' | 'everyThreeDays' | 'checkpoints' | 'checkpointsEnded' | 'ended'

/**
 * What a reader can expect for THIS post, right now.
 *
 * Returns null when the post has no publish date, because then there is no age
 * to band it by and any cadence claim would be invented.
 */
export function refreshCadence(
  publishedAt: Date | null | undefined,
  now: Date = new Date(),
  /**
   * Whether the post still holds a field its platform has never released
   * (`hasUnmeasuredField`). Such a post keeps refreshing past the 30-day
   * window, on the slowest tier, until UNMEASURED_MAX_AGE_DAYS.
   */
  opts: { unmeasured?: boolean; checkpoints?: boolean } = {}
): RefreshCadence | null {
  if (!publishedAt) return null

  const ageDays = (now.getTime() - publishedAt.getTime()) / 86_400_000
  if (opts.checkpoints) {
    const last = X_CHECKPOINT_DAYS[X_CHECKPOINT_DAYS.length - 1]
    return ageDays < last ? 'checkpoints' : 'checkpointsEnded'
  }
  if (ageDays >= METRICS_MAX_AGE_DAYS) {
    return opts.unmeasured && ageDays < UNMEASURED_MAX_AGE_DAYS ? 'everyThreeDays' : 'ended'
  }

  const tier = REFRESH_TIERS.find((t) => ageDays < t.maxAgeDays) ?? REFRESH_TIERS[REFRESH_TIERS.length - 1]
  if (tier.minIntervalMs === 0) return 'sixHourly'
  if (tier.minIntervalMs <= 24 * 60 * 60 * 1000) return 'daily'
  return 'everyThreeDays'
}
