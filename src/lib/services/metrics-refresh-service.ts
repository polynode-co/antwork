import { getAdminDb } from '@/lib/firebase-admin';
import { isSeededAccount } from '@/lib/socials/seeded-accounts';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { capabilityFor, capabilityVariantFor, type CapabilityVariant } from '@/lib/metrics/capabilities';
import type { ReachBasis } from '@/lib/metrics/metric-model';
import type { SocialAccount, ScheduledPost, PlatformError, PlatformSuccess, PostMetrics } from '@/types/database';
import { METRICS_FETCHERS, isMetricsSupportedPlatform } from '@/lib/platforms/metrics';
import { facebookPublishType, isFacebookStoryPost } from '@/lib/platforms/facebook/story';
import { isLossyTikTokVideoId, isTikTokPublishId, TIKTOK_NON_PUBLIC_PRIVACY, tiktokVideoUrl } from '@/lib/platforms/tiktok/post-url';
import { fetchTikTokPublishStatus } from '@/lib/platforms/tiktok/publish-status';
import { tiktokProcessingOutcome, type TikTokProcessingOutcome } from '@/lib/platforms/tiktok/processing-outcome';
import { failureKind } from '@/lib/posts/failure-kind';
import { retrySurfaceOf } from '@/lib/posts/retry-surface';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { emitPostEvent } from '@/lib/webhooks/emit';
import { PUBLISH_CLAIMS_FIELD } from '@/lib/posts/publish-claim';
import { EARLY_READ_SKIP_IF_READ_WITHIN_MS, LIVE_READ_MIN_AGE_MS, MAX_X_READS_PER_RUN, manualRefreshAllowed, manualRefreshAvailableAt, manualRefreshPostCap, METRICS_MAX_AGE_DAYS, REFRESH_TIERS, UNMEASURED_MAX_AGE_DAYS, isCheckpointDue, liveReadFloorMs, usesCheckpoints } from '@/lib/metrics/refresh-cadence';
import { hasUnmeasuredField } from '@/lib/metrics/unmeasured';
import { detectMediaTypeFromPath } from '@/lib/platforms/common/media-specs';

// Re-exported: the refresh's own tests read it from here.
export { hasUnmeasuredField };
import { log } from '@/lib/log';
import {
  CUMULATIVE_METRIC_FIELDS,
  type CumulativeMetricField,
  type MetricsFetchResult,
} from '@/lib/platforms/common/metrics-fetch';

const adminDb = getAdminDb();

/**
 * The window is read in pages of this size, ordered `publishedAt` ASC (the only
 * order the index serves), until a page comes back short.
 *
 * Not one capped read: because the order is ASC, a window holding more posts
 * than the cap would cut the NEWEST, and every post published after the
 * cutoff would keep `metricsFetchedAt: null`, so analytics would read as a
 * collapse that was really unmeasured posts.
 */
const PAGE_SIZE = 1000;

/**
 * Safety ceiling on posts matched per run: a runaway query, not a working set.
 * Reads are cheap next to refreshes (most matched posts are not due, see
 * isRefreshDue), so it is set far above a normal window.
 */
const MAX_POSTS_PER_RUN = 20000;

/**
 * Wall-clock budget for the refresh loop, inside Cloud Run's 600s deadline.
 * Posts are refreshed newest first, so when it binds the ones left for the next
 * tick are the oldest, whose numbers have mostly stopped moving.
 */
const RUN_BUDGET_MS = 480_000;

/** The past-window tail read (see UNMEASURED_MAX_AGE_DAYS), unchanged at 1,500. */
const TAIL_LIMIT = 1500;

/** Posts refreshed at once across every platform. */
const REFRESH_CONCURRENCY = 8;

/**
 * Posts of one platform refreshed at once. LinkedIn personal posts cost 4
 * requests per fetch against the app's daily quota and X bills per read, so
 * both stay at 2; the concurrency changes how fast the reads happen, never how
 * many there are.
 */
const PLATFORM_CONCURRENCY: Record<string, number> = { linkedin: 2, x: 2 };
const DEFAULT_PLATFORM_CONCURRENCY = 3;

/** A counting semaphore that hands a released slot straight to the next waiter. */
export function createSemaphore(limit: number) {
  let active = 0;
  const waiting: Array<() => void> = [];
  return {
    async acquire(): Promise<void> {
      if (active < limit) {
        active++;
        return;
      }
      await new Promise<void>(resolve => waiting.push(resolve));
    },
    release(): void {
      const next = waiting.shift();
      if (next) next();
      else active--;
    },
  };
}

interface MetricsRefreshResult {
  total: number;
  /** Posts in the window that were not due on this tick (see isRefreshDue). */
  notDue: number;
  updated: number;
  failed: number;
  skipped: number;
  truncated: boolean;
  /** Due posts not refreshed because RUN_BUDGET_MS ran out; the oldest of them. */
  deferred: number;
  /** Due X posts left for the next tick by MAX_X_READS_PER_RUN; the oldest of them. */
  xDeferred: number;
  /** Posts past the window kept because a field has never been measured. */
  unmeasuredTail: number;
  errors: Array<{ postId: string; platform: string; error: string }>;
  /**
   * Why posts were skipped, by reason. A post whose account went inactive is
   * skipped on every tick and its metrics freeze — it was counted with
   * soft-deleted posts and never surfaced. Bounded keys, no ids.
   */
  skipReasons: Record<string, number>;
  /**
   * Reads that succeeded but could not establish some or all fields, keyed
   * `platform:reason`. These count as `updated`, which is right — the post
   * was read — but they are not measurements, and a run where every Instagram
   * insights call returned 403 looked identical to a clean one.
   */
  unreadable: Record<string, number>;
}

type PostWithRef = ScheduledPost & { _ref: FirebaseFirestore.DocumentReference };
type MetricsPlatformKey = keyof NonNullable<ScheduledPost['platformMetrics']>;

interface RefreshOnePostOutcome {
  status: 'updated' | 'skipped' | 'failed';
  platformMetrics: Record<string, PostMetrics>;
  errors: Array<{ postId: string; platform: string; error: string }>;
  skipReason?: 'not_published' | 'no_active_bound_account' | 'facebook_story' | 'instagram_story_expired' | 'tiktok_awaiting_video_id';
  /** `platform:reason` for each read that left fields unavailable. */
  unreadable?: string[];
}

/**
 * Fields a PostMetrics row carries a number for — *if the platform measures
 * them*.
 *
 * The qualifier is the whole point. Forcing these four to 0 unconditionally is
 * what manufactures structural zeros at the storage layer: Pinterest has no
 * likes endpoint, so `likes: 0` was written for every pin and rendered beside
 * LinkedIn's real counts as though Pinterest had been measured and found
 * wanting. With a platform in hand the guard consults
 * `src/lib/metrics/capabilities.ts` and simply leaves the key absent, which
 * `daily-rollup` already reads as a 0 delta via its `?? 0`.
 */
const REQUIRED_METRIC_FIELDS: CumulativeMetricField[] = ['likes', 'comments', 'shares', 'impressions'];

export interface GuardedMetrics {
  metrics: PostMetrics;
  degradedFields: CumulativeMetricField[];
  /**
   * Fields whose meaning changed between the stored value and this read, so the
   * two are not the same quantity and must not be diffed.
   *
   * The case that forced this: Instagram moving off the deprecated
   * `impressions` onto `views`. Every IG post has `impressions: 0` stored, the
   * monotonic guard permits an increase, so the first `views` read jumps 0 → N
   * and `daily-rollup` books the post's entire lifetime as one day. That is the
   * exact phantom spike the guard exists to prevent, arriving through the front
   * door. The rollup treats a rebased field's delta as 0 for that day.
   */
  rebasedFields: CumulativeMetricField[];
}

/** What the guard needs in order to tell a real zero from an unmeasurable one. */
export interface GuardContext {
  platform?: string;
  variant?: CapabilityVariant;
  /** `basis` stored alongside the previous metrics, when there was one. */
  previousBasis?: Partial<Record<CumulativeMetricField, ReachBasis>>;
  /** `degradedFields` stored on the previous read: fields it could not measure. */
  previousDegraded?: readonly CumulativeMetricField[] | null;
}

/**
 * Reconcile a fresh read against the last stored value so a lifetime counter can
 * never go down.
 *
 * These are cumulative counters: likes, impressions and the rest only ever grow.
 * A decrease therefore means the read failed, not that engagement was lost — and
 * writing that decrease is actively destructive, because `daily-rollup` diffs
 * consecutive snapshots. A counter that drops to 0 makes the next day's diff
 * re-count the post's entire lifetime as a single day of engagement. That is the
 * origin of phantom spikes in analytics (a post's impressions swinging to near
 * zero and back on consecutive days).
 *
 * Two things get carried forward from the previous snapshot:
 *   - fields the fetcher explicitly reported as `unavailable`
 *   - fields that came back lower than the stored value
 *
 * Both are recorded in `degradedFields` so a failed read is auditable rather
 * than silently laundered into a real-looking number. The day's delta becomes 0,
 * which is the honest answer when we could not read the counter.
 *
 * Genuine decreases (an unlike, a deleted comment) are small and rare; flooring
 * at the running maximum is the right estimate for a lifetime counter, and it
 * makes the `Math.max(0, ...)` clamp in daily-rollup a redundant safety net
 * instead of a corruption amplifier.
 */
export function applyMonotonicGuard(
  fetched: MetricsFetchResult,
  previous: PostMetrics | undefined,
  ctx: GuardContext = {},
): GuardedMetrics {
  const unavailable = new Set<CumulativeMetricField>(fetched.unavailable ?? []);
  const inapplicable = new Set<CumulativeMetricField>(fetched.inapplicable ?? []);
  const degradedFields: CumulativeMetricField[] = [];
  const rebasedFields: CumulativeMetricField[] = [];

  /**
   * Built as a partial so an unsupported field can be genuinely absent rather
   * than 0, then asserted back to `PostMetrics` on return.
   *
   * The assertion is sound for every consumer: `daily-rollup` reads each field
   * as `?? 0`, so an absent key is a 0 delta, and the read model in
   * `src/lib/metrics/` decides supported-ness from the capability table rather
   * than from the stored value. Widening the four required fields on
   * `PostMetrics` itself would be the more honest type, but it ripples through
   * 18 files — several of which the analytics rebuild deletes outright — so it
   * is deliberately left for that pass.
   */
  const metrics: Partial<PostMetrics> = {};

  /**
   * Whether a missing value should be written as 0 or left absent.
   *
   * Without a platform we cannot tell, so we keep the old unconditional
   * behaviour — that keeps every existing caller and test working. With one, an
   * explicitly unsupported field is left off the document entirely rather than
   * asserting the post genuinely scored zero.
   */
  const forcesZero = (field: CumulativeMetricField): boolean => {
    if (!REQUIRED_METRIC_FIELDS.includes(field)) return false;
    if (!ctx.platform) return true;
    return capabilityFor(ctx.platform, field, ctx.variant)?.supported !== false;
  };

  for (const field of CUMULATIVE_METRIC_FIELDS) {
    const prev = previous?.[field];
    const raw = fetched[field];

    // The capability table wins over anything a fetcher sends. Several still
    // return a hardcoded 0 for fields their API has no endpoint for — Pinterest
    // likes, YouTube shares, Facebook comments — and one forgotten `0` is all
    // it takes to put a fabricated number back into storage. Enforcing it here
    // as well as in each fetcher means a new platform cannot reintroduce the
    // problem by omission.
    if (ctx.platform && capabilityFor(ctx.platform, field, ctx.variant)?.supported === false) {
      /**
       * Unsupported must not mean "delete what we already measured".
       *
       * Some variants are a property of the platform (Pinterest exposes no
       * likes, ever) and those never have a previous value, so this branch is
       * a no-op for them. But `x:basic` is a property of THIS READ: X only
       * serves non-public metrics for posts under 30 days old
       * (docs.x.com/x-api/fundamentals/metrics), so on day 31 the fetcher
       * declares no basis, the variant falls to basic, and the field was being
       * dropped from `metrics`. The write below is a whole-object `.set` of
       * `platformMetrics.<platform>`, so dropping the key deleted the number.
       *
       * Every X post therefore lost its impressions the moment it turned 30
       * days old — silently, and without being marked degraded, so nothing
       * downstream could tell the difference between "we never knew" and "we
       * knew and threw it away". X posts older than a month reported almost no impressions,
       * because they had been emptied.
       *
       * Carrying the last real reading forward is the same contract as the
       * `unavailable` branch below, and it is flagged degraded for the same
       * reason: it was measured earlier, not on this read.
       */
      if (prev != null) {
        degradedFields.push(field);
        metrics[field] = prev;
      }
      continue;
    }

    // The post's type cannot have this field (watch time on a photo). Nothing
    // was missed, so nothing is degraded; a value stored before the field was
    // known to be inapplicable is kept rather than deleted.
    if (inapplicable.has(field)) {
      if (prev != null) metrics[field] = prev;
      continue;
    }

    if (unavailable.has(field)) {
      degradedFields.push(field);
      if (prev != null) metrics[field] = prev;
      else if (forcesZero(field)) metrics[field] = 0;
      continue;
    }

    if (raw == null) {
      // Platform does not report this optional field. Keep any prior value
      // rather than dropping it from the document.
      if (prev != null) metrics[field] = prev;
      else if (forcesZero(field)) metrics[field] = 0;
      continue;
    }

    // The number changed meaning since the last read — Instagram's deprecated
    // `impressions` becoming `views`. Old and new are different quantities, so
    // neither the monotonic floor nor tomorrow's diff applies. Take the new
    // value and tell the rollup to skip one day's delta.
    const prevBasis = ctx.previousBasis?.[field];
    const nextBasis = fetched.basis?.[field];
    if (prevBasis && nextBasis && prevBasis !== nextBasis) {
      rebasedFields.push(field);
      metrics[field] = raw;
      continue;
    }

    // The first real reading of a field that has never been measured. Instagram
    // and Threads withhold views, reach, saves and shares from a token without
    // the insights permission, so until then the stored value is the placeholder
    // 0 written above, not a measurement. When the permission lands, the first
    // read returns the post's whole lifetime, and diffing that against the
    // placeholder books every view the post ever had on that day. That
    // is the same 0→N spike `rebasedFields` exists to stop, so it is treated
    // the same way: take the value, and tell the rollup to skip one day's delta.
    // A field once read as a real 0 and then degraded loses at most that one
    // day's delta here, which is the cheaper error.
    if (ctx.previousDegraded?.includes(field) && (prev ?? 0) === 0 && raw > 0) {
      rebasedFields.push(field);
      metrics[field] = raw;
      continue;
    }

    // A field this post has never had a value for, on a post that HAS been
    // read before: a metric the pipeline started collecting after the post
    // was published (link clicks, profile visits, follows, watch time), or a
    // LinkedIn counter first read today. Its first reading is the post's whole
    // lifetime, and the rollup would diff it against nothing and book all of
    // it on today. Same remedy as a basis change: take it, skip one delta.
    if (prev == null && previous != null && raw > 0) {
      rebasedFields.push(field);
      metrics[field] = raw;
      continue;
    }

    if (prev != null && raw < prev) {
      degradedFields.push(field);
      metrics[field] = prev;
      continue;
    }

    metrics[field] = raw;
  }

  return { metrics: metrics as PostMetrics, degradedFields, rebasedFields };
}

/**
 * How stale a post's metrics may be before the 6h cron refetches them, by post
 * age. Engagement decays fast: most of a post's lifetime engagement lands in its first days.
 * Polling every post every 6 hours for 30 days would spend the API budget on posts that have
 * stopped moving, which matters because
 * LinkedIn personal posts cost 4 requests per fetch against a daily app quota.
 *
 * Thresholds sit slightly under their nominal cadence so a tick that runs a few
 * minutes late does not skip a whole period.
 */
// Moved to `@/lib/metrics/refresh-cadence` so the Performance card can caption
// itself with the SAME ladder the cron runs on. A client component cannot import
// this module (firebase-admin), and a second copy of the numbers would let the UI
// promise a cadence the cron does not keep.

/**
 * Decide whether a post is due for a metrics refresh on this tick.
 *
 * A post with no recorded refresh is always due. The `maxAgeDays` bound on the
 * query still decides when a post leaves the working set entirely.
 */
export function isRefreshDue(
  publishedAt: Date | undefined,
  metricsUpdatedAt: Date | undefined,
  now: Date = new Date(),
): boolean {
  if (!metricsUpdatedAt) return true;
  if (!publishedAt) return true;

  const ageDays = (now.getTime() - publishedAt.getTime()) / (24 * 60 * 60 * 1000);
  const tier = REFRESH_TIERS.find(t => ageDays < t.maxAgeDays) ?? REFRESH_TIERS[REFRESH_TIERS.length - 1];
  return now.getTime() - metricsUpdatedAt.getTime() >= tier.minIntervalMs;
}

/**
 * Refresh metrics for a single post: hit each connected platform's API, write
 * the aggregated numbers + a daily history snapshot back to Firestore, and
 * return what we wrote.
 *
 * Called by the 6h cron (`fetchAllPostMetrics`). Sleeps 200 ms between account fetches to spread
 * platform API load.
 */
/**
 * Write the day's snapshot, one row per (post × platform × day).
 *
 * This is the ONLY home for engagement history. It replaced
 * `posts/{id}/metrics_history/{date}`, a subcollection, for one reason that no
 * amount of cleverness got around: PostHog's Firebase warehouse source syncs
 * COLLECTIONS, and a subcollection is only addressable by collection-group
 * query. The richest data in the product was the only data that could not be
 * queried in SQL beside the product events.
 *
 * Flat scalars, not a nested `platforms` map — the warehouse renders a nested
 * map as one opaque JSON column (see `firestore_posts.platform_metrics`), which
 * defeats the point. One row per platform per day joins to
 * `firebase.firestore_posts` on `_firestore_id`.
 *
 * Deterministic id `${postId}_${platform}_${date}`, so several refreshes in a
 * day overwrite rather than duplicate — the same contract the dated
 * subcollection doc had, and what `daily-rollup` relies on for its O(1)
 * baseline lookup.
 *
 * NOT best-effort any more. While a subcollection also held this data a failed
 * write here cost an analytics row; now it costs the day's history outright, so
 * the caller treats a throw as a failed refresh and the next run rewrites it.
 */
async function writeFlatSnapshots(
  post: PostWithRef,
  platformMetrics: Record<string, PostMetrics>,
  basisByPlatform: Record<string, Record<string, string>>,
  degradedByPlatform: Record<string, CumulativeMetricField[]>,
  rebasedByPlatform: Record<string, CumulativeMetricField[]>,
  dateKey: string,
): Promise<void> {
  const publishedAt = post.publishedAt;
  const ageDays = publishedAt
    ? Math.floor((Date.now() - publishedAt.getTime()) / (24 * 60 * 60 * 1000))
    : null;

  for (const [platform, metrics] of Object.entries(platformMetrics)) {
    // Deterministic id so a re-run of the same day overwrites rather than
    // duplicating — the same contract the dated subcollection doc has.
    const docId = `${post.id}_${platform}_${dateKey}`;
    try {
      await adminDb
        .collection('post_metric_snapshots')
        .doc(docId)
        .set(
          {
            postId: post.id,
            workspaceId: post.workspaceId,
            ownerId: (post as ScheduledPost & { ownerId?: string }).ownerId ?? null,
            accountId: post.accountId ?? null,
            platform,
            /**
             * The platform this post is actually bound to, and whether THIS row
             * is for it.
             *
             * Always true on rows written here — `refreshOnePost` skips any
             * platform that is not the bound account's — but written explicitly
             * so the column is never null. It exists for the backfill, where it
             * is not always true: some published prd posts carry stored
             * metrics for a platform they are no longer bound to, left from
             * before the single-account migration, and nothing refreshes those
             * entries any more. They are real historical readings and worth
             * keeping, but a `GROUP BY platform` that silently includes them
             * reports TikTok engagement for a post that publishes to LinkedIn.
             * Tagging lets a query exclude them on purpose rather than by luck.
             */
            boundPlatform: post.platform ?? null,
            isBoundPlatform: true,
            date: dateKey,
            publishedAt: publishedAt ?? null,
            ageDays,
            // Flat, and ABSENT rather than 0 when the platform does not report
            // the field — a null in the warehouse is a fact, a zero is a lie.
            ...Object.fromEntries(
              Object.entries(metrics).filter(([, v]) => typeof v === 'number'),
            ),
            // A platform that reports reach and no impressions (a Facebook
            // page post) declares only `basis.reach`. Defaulting straight to
            // 'impressions' tagged those rows as true impressions, so the rollup
            // and the engagement series would have summed reach into them.
            reachBasis:
              basisByPlatform[platform]?.impressions ??
              basisByPlatform[platform]?.reach ??
              'impressions',
            degradedFields: degradedByPlatform[platform] ?? null,
            // Only when set. The write merges into the day's row, so a second
            // refresh the same day wrote `null` over the first one's flag, and
            // the rollup went back to diffing a rebased field — the 0→N spike
            // the flag exists to prevent.
            ...(rebasedByPlatform[platform]?.length
              ? { rebasedFields: rebasedByPlatform[platform] }
              : {}),
            recordedAt: Timestamp.now(),
          },
          { merge: true },
        );
    } catch (flatErr) {
      // error-reporting: log-only — collected by the caller, which marks the
      // refresh failed. Rethrowing here would abandon the remaining platforms.
      log.error('metric snapshot write failed', {
        job: 'metrics_refresh',
        postId: post.id,
        platform,
        date: dateKey,
        error: flatErr instanceof Error ? flatErr.message : String(flatErr),
      });
      throw flatErr;
    }
  }
}

async function refreshOnePost(
  post: PostWithRef,
  workspaceAccounts: SocialAccount[],
): Promise<RefreshOnePostOutcome> {
  const errors: Array<{ postId: string; platform: string; error: string }> = [];
  const platformMetrics: Record<string, PostMetrics> = {};
  const metricsUpdate: Record<string, unknown> = {};
  const degradedByPlatform: Record<string, CumulativeMetricField[]> = {};
  const rebasedByPlatform: Record<string, CumulativeMetricField[]> = {};
  /**
   * What each platform's reach number actually counts, per snapshot.
   *
   * Already persisted on the post itself, but the history row did not carry it
   * — so `daily-rollup` had no way to know that LinkedIn's `impressions` and
   * TikTok's `views` are different quantities, and summed them into one daily
   * total anyway. Recording it here is what lets the rollup refuse that sum.
   */
  const basisByPlatform: Record<string, Record<string, string>> = {};

  if (!post.platformStatus) {
    return { status: 'skipped', platformMetrics, errors, skipReason: 'not_published' };
  }
  // A Page Story's id has none of the post or photo fields either Facebook
  // fetcher asks for, and the story is gone after 24 hours. Asking anyway is a
  // 400 on every tick, logged as an unreadable read; not asking is the answer.
  if (isFacebookStoryPost(post)) {
    return { status: 'skipped', platformMetrics, errors, skipReason: 'facebook_story' };
  }
  // An Instagram story's media object is deleted 24 hours after it goes up,
  // and its insights with it: every later read is "does not exist".
  if (isExpiredInstagramStory(post)) {
    return { status: 'skipped', platformMetrics, errors, skipReason: 'instagram_story_expired' };
  }
  const unreadable: string[] = [];

  let anyUpdated = false;

  // Single-account: the bound account is post.accountId.
  const boundAccount = post.accountId
    ? workspaceAccounts.find(a => a.id === post.accountId)
    : undefined;

  let awaitingTikTokVideo = false;

  for (const [platform, status] of Object.entries(post.platformStatus)) {
    if (!isMetricsSupportedPlatform(platform)) continue;
    let postId = extractPostIdFromStatus(status);
    if (!postId || !boundAccount || boundAccount.platform !== platform) continue;

    // A TikTok publish id reads as "not found" from the video query; the video
    // id has to be fetched first, and only a public post ever gets one. A
    // rounded id (stored before `parseTikTokStatusJson`) is fetched again from
    // the publish id kept beside it; `videoIdExact` stops a real id that
    // happens to look rounded from being fetched on every tick.
    if (platform === 'tiktok' && tiktokVideoIdNeedsResolving(postId, status as PlatformSuccess)) {
      const videoId = await resolveTikTokVideo(post, boundAccount, postId, status as PlatformSuccess);
      if (!videoId) {
        awaitingTikTokVideo = true;
        continue;
      }
      postId = videoId;
    }

    try {
      const fetcher = METRICS_FETCHERS[platform];
      const stored = post.platformMetrics?.[platform as MetricsPlatformKey];
      const metrics = await fetcher(boundAccount, postId, {
        isVideo: postHasVideo(post),
        publishedAt: toDate(post.publishedAt),
        previous: stored
          ? { metrics: stored.metrics, fetchedAt: toDate(stored.fetchedAt) }
          : undefined,
      });
      if (metrics.unavailable?.length) {
        unreadable.push(`${platform}:${metrics.unavailableReason ?? 'unspecified'}`);
      }

      // Never let a cumulative counter move backwards — see applyMonotonicGuard.
      const previous = stored?.metrics;
      const { metrics: collected, degradedFields, rebasedFields } = applyMonotonicGuard(
        metrics,
        previous,
        {
          platform,
          variant: capabilityVariantFor(platform, boundAccount, metrics),
          previousBasis: (stored as { basis?: GuardContext['previousBasis'] } | undefined)?.basis,
          previousDegraded: (stored as { degradedFields?: CumulativeMetricField[] | null } | undefined)?.degradedFields,
        },
      );

      if (degradedFields.length) {
        degradedByPlatform[platform] = degradedFields;
        log.warn('carried forward degraded metrics', {
          job: 'metrics_refresh',
          postId: post.id,
          platform,
          degradedFields,
        });
      }

      if (rebasedFields.length) {
        rebasedByPlatform[platform] = rebasedFields;
        log.warn('metric changed meaning, rebasing', {
          job: 'metrics_refresh',
          postId: post.id,
          platform,
          rebasedFields,
        });
      }

      metricsUpdate[`platformMetrics.${platform}`] = {
        metrics: collected,
        fetchedAt: Timestamp.now(),
        ...(degradedFields.length ? { degradedFields } : {}),
        // Persisted so the NEXT read can tell whether the meaning changed
        // again, and so the read model can label the number correctly.
        ...(metrics.basis ? { basis: metrics.basis } : {}),
        // Consumed by daily-rollup, which must not diff a rebased field against
        // a value that counted something else. Without this the first Instagram
        // `views` read books the post's entire lifetime as one day.
        ...(rebasedFields.length ? { rebasedFields } : {}),
        // Read by `buildMetricCells`, which shows these as "not available for
        // this type" rather than as a counter it never managed to fetch.
        ...(metrics.inapplicable?.length ? { inapplicableFields: metrics.inapplicable } : {}),
      };
      // A permalink the read carried replaces a different stored link: publish
      // may have stored one built from an id that makes no working URL.
      const storedUrl = (status as { publishedUrl?: string | null }).publishedUrl;
      if (metrics.permalink && metrics.permalink !== storedUrl) {
        metricsUpdate[`platformStatus.${platform}.publishedUrl`] = metrics.permalink;
      }
      if (metrics.basis) {
        basisByPlatform[platform] = metrics.basis as Record<string, string>;
      }
      platformMetrics[platform] = collected;
      anyUpdated = true;
    } catch (error) {
      // error-reporting: log-only — collected into the errors array the caller
      // returns and surfaces
      const errorMessage = error instanceof Error ? error.message : String(error);
      log.error('platform metrics fetch failed', {
        job: 'metrics_refresh',
        postId: post.id,
        platform,
        accountId: boundAccount.id,
        error: errorMessage,
      });
      errors.push({ postId: post.id, platform, error: errorMessage });
    }
    // Small delay between platform API calls to avoid rate limiting.
    await new Promise(resolve => setTimeout(resolve, 200));
  }

  if (!anyUpdated) {
    return errors.length
      ? { status: 'failed', platformMetrics, errors }
      : {
          status: 'skipped',
          platformMetrics,
          errors,
          skipReason: awaitingTikTokVideo
            ? 'tiktok_awaiting_video_id'
            : 'no_active_bound_account',
        };
  }

  try {
    // One home for engagement history: the flat, top-level
    // `post_metric_snapshots`. The `posts/{id}/metrics_history` subcollection
    // this replaces could not be reached by the PostHog Firebase warehouse
    // source, which syncs collections — so the data that mattered most was the
    // only data nobody could query in SQL.
    const dateKey = new Date().toISOString().split('T')[0];

    // History first, then the post. `metricsUpdatedAt` is what the cadence
    // tiers read, so stamping it before a snapshot write that then failed
    // told the next ticks the post was fresh — the day's row was never
    // retried. A failure here now leaves the post due again.
    await writeFlatSnapshots(post, platformMetrics, basisByPlatform, degradedByPlatform, rebasedByPlatform, dateKey);

    await post._ref.update({
      ...metricsUpdate,
      metricsUpdatedAt: Timestamp.now(),
    });

    return { status: 'updated', platformMetrics, errors, unreadable };
  } catch (error) {
    // error-reporting: log-only — collected into the errors array the caller
    // returns and surfaces
    const errorMessage = error instanceof Error ? error.message : String(error);
    log.error('post metrics write failed', {
      job: 'metrics_refresh',
      postId: post.id,
      error: errorMessage,
    });
    errors.push({ postId: post.id, platform: 'firestore', error: errorMessage });
    return { status: 'failed', platformMetrics, errors };
  }
}

/**
 * Whether a TikTok post's stored id has to be fetched from TikTok: it is still
 * the publish id, or it is a video id rounded by `response.json()` before
 * `parseTikTokStatusJson`, with the publish id kept beside it to ask again.
 * `videoIdExact` stops a real id that happens to look rounded from being
 * fetched on every tick.
 */
export function tiktokVideoIdNeedsResolving(
  postId: string,
  status: Pick<PlatformSuccess, 'publishId' | 'videoIdExact'>,
): boolean {
  if (isTikTokPublishId(postId)) return true;
  return !!status.publishId && !status.videoIdExact && isLossyTikTokVideoId(postId);
}

/**
 * Whether a TikTok post still holding its publish id is worth a status/fetch.
 * Unknown privacy (older posts) is asked. A non-public one is asked only while
 * it is flagged `processing`: TikTok had not taken the video when the publish
 * worker stopped polling, so it may yet fail. Once TikTok has taken it, the
 * answer for that audience can only be an empty list.
 */
export function shouldResolveTikTokVideo(
  post: Pick<ScheduledPost, 'accountId' | 'platformMetadata'>,
  status: Pick<PlatformSuccess, 'processing'> = {},
): boolean {
  return status.processing === true || tiktokAudienceIsPublic(post);
}

/** Whether TikTok ever gives the post's audience a video id. Unknown privacy counts as public. */
function tiktokAudienceIsPublic(post: Pick<ScheduledPost, 'accountId' | 'platformMetadata'>): boolean {
  const meta = post.accountId ? post.platformMetadata?.[post.accountId] : undefined;
  const privacy = typeof meta?.privacyLevel === 'string' ? meta.privacyLevel : null;
  return !privacy || !TIKTOK_NON_PUBLIC_PRIVACY.has(privacy);
}

/**
 * Ask TikTok what became of a post still holding its publish id, and write the
 * answer (`tiktokProcessingOutcome` names each one). The publish worker polls
 * for a few minutes; moderation, a refusal or nothing at all can come after
 * that, and posts published before this existed only ever stored the publish
 * id. This read is what settles them.
 *
 * With a video id, `postId` becomes it (what metrics and the URL need); the
 * publish id moves to `publishId` and is never overwritten. Returns the video
 * id, or null while there is none to read metrics with.
 */
async function resolveTikTokVideo(
  post: PostWithRef,
  account: SocialAccount,
  storedPostId: string,
  status: PlatformSuccess,
): Promise<string | null> {
  if (!shouldResolveTikTokVideo(post, status)) return null;
  const publishId = status.publishId ?? storedPostId;
  try {
    const result = await fetchTikTokPublishStatus(account, publishId);
    const outcome = tiktokProcessingOutcome(result, {
      isPublic: tiktokAudienceIsPublic(post),
      publishedAtMs: toDate(post.publishedAt)?.getTime() ?? null,
      nowMs: Date.now(),
    });
    if (outcome.kind === 'failed') {
      await failProcessingTikTokPost(post, publishId, result.status, outcome);
      return null;
    }
    if (outcome.kind === 'settled') {
      // TikTok took it, and this audience never gets a video id: done.
      if (status.processing) await post._ref.update({ 'platformStatus.tiktok.processing': FieldValue.delete() });
      return null;
    }
    if (outcome.kind !== 'resolved') return null;
    const url = tiktokVideoUrl(outcome.videoId);
    await post._ref.update({
      'platformStatus.tiktok.postId': outcome.videoId,
      'platformStatus.tiktok.publishId': publishId,
      'platformStatus.tiktok.videoIdExact': true,
      // Replaces a link built on a rounded id or on a display name.
      'platformStatus.tiktok.publishedUrl': url ?? FieldValue.delete(),
      // TikTok has made it public: no longer "processing on TikTok".
      'platformStatus.tiktok.processing': FieldValue.delete(),
    });
    log.info('tiktok video id resolved', { job: 'metrics_refresh', postId: post.id });
    return outcome.videoId;
  } catch (error) {
    // error-reporting: log-only — a status read that fails is retried on the
    // next due tick; the post stays published with its profile link meanwhile
    log.warn('tiktok status fetch failed', {
      job: 'metrics_refresh',
      postId: post.id,
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

/**
 * A post written as published that TikTok then refused, or never finished
 * taking: it becomes `failed` with the reason, and the owner hears of it as of
 * any publish failure (the `publish_completed` line, `post_publish_failed`,
 * the `post.failed` webhook and Slack).
 *
 * In a transaction that re-reads the post: it is written only while the post
 * is still published on this publish id, so a post deleted, or published
 * again, between the read and here is left alone, and two reads of one post
 * report one failure.
 */
async function failProcessingTikTokPost(
  post: PostWithRef,
  publishId: string,
  tiktokStatus: string | null,
  outcome: Extract<TikTokProcessingOutcome, { kind: 'failed' }>,
): Promise<void> {
  const now = Timestamp.now();
  const failure: PlatformError & { publishId: string } = {
    status: 'failed',
    errorMessage: outcome.errorMessage,
    actionableAdvice: outcome.actionableAdvice,
    failedAt: now,
    // Kept so the publish TikTok dropped can still be traced.
    publishId,
  };
  const written = await adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(post._ref);
    const data = snap.data();
    const entry = data?.platformStatus?.tiktok as { status?: string; postId?: string; publishId?: string } | undefined;
    if (!data || data.status !== 'published' || data.deletedAt || entry?.status !== 'success') return false;
    if ((entry.publishId ?? entry.postId) !== publishId) return false;
    tx.update(post._ref, {
      'platformStatus.tiktok': failure,
      status: 'failed',
      errorMessage: outcome.errorMessage,
      // Kept on a publish that succeeded (`publish-claim.ts`); nothing is in
      // flight, so publishing again must not wait for it to lapse.
      [`${PUBLISH_CLAIMS_FIELD}.tiktok`]: FieldValue.delete(),
      updatedAt: now,
    });
    return true;
  });
  if (!written) return;

  log.warn('publish completed', {
    event: 'publish_completed',
    outcome: 'failed',
    platform: 'tiktok',
    reason: 'platform_rejected',
    postId: post.id,
    workspaceId: post.workspaceId,
    retryable: false,
    after_publish: true,
    tiktok_status: tiktokStatus,
    tiktok_outcome: outcome.reason,
  });
  await captureServer(post.ownerId, EVENTS.POST_PUBLISH_FAILED, {
    platform: 'tiktok',
    post_id: post.id,
    workspace_id: post.workspaceId,
    reason: 'platform_rejected',
    created_via: post.createdVia ?? 'unknown',
    trigger: post.publishTrigger ?? 'scheduled',
    retry_surface: retrySurfaceOf(post),
    retryable: false,
    // TikTok's answer came after the post was written as published.
    after_publish: true,
    tiktok_status: tiktokStatus,
    tiktok_outcome: outcome.reason,
    platform_error: outcome.errorMessage.slice(0, 160),
    recognised: true,
    failure_kind: failureKind('tiktok', failure),
    auto_retry: false,
  });
  await emitPostEvent('post.failed', post.id, post.workspaceId);
}

const INSTAGRAM_STORY_LIFETIME_MS = 24 * 60 * 60 * 1000;

/** Instagram's publish type is stored per account in `platformMetadata`, as Facebook's is. */
function isExpiredInstagramStory(post: ScheduledPost, now = new Date()): boolean {
  if ((post.platform || '').toLowerCase() !== 'instagram') return false;
  if (facebookPublishType(post.platformMetadata, post.accountId) !== 'story') return false;
  const publishedAt = toDate(post.publishedAt);
  return !!publishedAt && now.getTime() - publishedAt.getTime() > INSTAGRAM_STORY_LIFETIME_MS;
}

/** The longest a reader waits on a live read before being answered with what is stored. */
const LIVE_READ_WAIT_MS = 5_000;

/**
 * On-view LinkedIn reads one instance makes per UTC day. The per-post floor
 * bounds one post; this bounds many posts watched at once, so views can never
 * be what spends the app's daily LinkedIn quota (4 requests per read).
 * Per instance, so it is a ceiling on a runaway, not an exact budget.
 */
const LINKEDIN_LIVE_READS_PER_DAY = 40;
const linkedinLiveReads = { day: '', count: 0 };

function takeLinkedInLiveRead(now: number): boolean {
  const day = new Date(now).toISOString().slice(0, 10);
  if (linkedinLiveReads.day !== day) {
    linkedinLiveReads.day = day;
    linkedinLiveReads.count = 0;
  }
  if (linkedinLiveReads.count >= LINKEDIN_LIVE_READS_PER_DAY) return false;
  linkedinLiveReads.count++;
  return true;
}

function millisOf(value: unknown): number | null {
  if (!value) return null;
  const v = value as { toMillis?: () => number };
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (value instanceof Date) return value.getTime();
  const parsed = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Whether a post someone is looking at should be read from its network now
 * (rules and reasons: `refresh-cadence.ts`, "A live read when someone looks").
 * Pure, for the test.
 *
 * - published, not deleted, at least `LIVE_READ_MIN_AGE_MS` old;
 * - not read or tried within its network's floor (`metricsUpdatedAt`,
 *   `liveReadRequestedAt`, and `firstReadRequestedAt` from before 2026-11-18);
 * - X, and a post past the schedule's 30-day window: only when nothing has ever
 *   read it, as before. `billed: false` (the web page) never spends an X read.
 */
export function wantsLiveRead(data: Record<string, unknown>, now: number, opts: { billed?: boolean } = {}): boolean {
  if (data.status !== 'published' || data.deletedAt) return false;
  const published = millisOf(data.publishedAt);
  if (published === null || now - published < LIVE_READ_MIN_AGE_MS) return false;
  const last = Math.max(
    millisOf(data.metricsUpdatedAt) ?? 0,
    millisOf(data.liveReadRequestedAt) ?? 0,
    millisOf(data.firstReadRequestedAt) ?? 0,
  );
  const platform = typeof data.platform === 'string' ? data.platform.toLowerCase() : undefined;
  if (usesCheckpoints(platform)) return opts.billed !== false && last === 0;
  if (now - published > METRICS_MAX_AGE_DAYS * 86_400_000) return last === 0;
  return now - last >= liveReadFloorMs(platform);
}

/**
 * One live read of a post someone is looking at: the post page
 * (`/api/posts/{id}/performance`), MCP `get_post` and `GET /api/v1/posts/{id}`.
 *
 * The scheduled refresh reads a new post within hours; an AI asked "how is it
 * doing?" ten minutes after publishing found every number `never_fetched` and
 * had to say so (2026-11-09). This runs the scheduled job's own
 * `refreshOnePost` for that post, so the numbers, history rows and guards are
 * the same. The claim is a transaction on `liveReadRequestedAt`, so two readers
 * at once read once, and a failed read waits out the floor rather than
 * repeating on every view. Waits at most `LIVE_READ_WAIT_MS`; never throws.
 *
 * Returns true when the post's metrics were written.
 */
export async function liveReadNow(
  ref: FirebaseFirestore.DocumentReference,
  now: number = Date.now(),
  opts: { billed?: boolean } = {},
): Promise<boolean> {
  try {
    const claimed = await getAdminDb().runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const data = (snap.data() ?? {}) as Record<string, unknown>;
      if (!snap.exists || !wantsLiveRead(data, now, opts)) return null;
      if (String(data.platform ?? '').toLowerCase() === 'linkedin' && !takeLinkedInLiveRead(now)) return null;
      tx.update(ref, { liveReadRequestedAt: Timestamp.fromMillis(now) });
      return data;
    });
    if (!claimed) return false;
    const post = hydratePostData(ref, claimed);
    const read = refreshOnePost(post, await loadWorkspaceAccounts(post.workspaceId)).then((o) => o.status === 'updated');
    const timeout = new Promise<boolean>((resolve) => setTimeout(() => resolve(false), LIVE_READ_WAIT_MS));
    return await Promise.race([read, timeout]);
  } catch (error) {
    // error-reporting: log-only — an extra read on top of the schedule;
    // without it the post is read on the next tick, as before.
    log.warn('live read failed', {
      job: 'metrics_live_read',
      postId: ref.id,
      error: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}

/** What an early read did, for the task's log line. */
export type EarlyReadOutcome = 'updated' | 'failed' | 'skipped' | 'not_published' | 'checkpoints' | 'read_recently' | 'missing';

/**
 * Whether a queued early read should still run. Pure, for the test.
 * Not for a post that is gone or no longer published, not for X (billed), and
 * not when a view or the schedule read it in the last few minutes.
 */
export function earlyReadVerdict(data: Record<string, unknown> | undefined, now: number): EarlyReadOutcome | 'read' {
  if (!data) return 'missing';
  if (data.status !== 'published' || data.deletedAt) return 'not_published';
  if (usesCheckpoints(typeof data.platform === 'string' ? data.platform.toLowerCase() : undefined)) return 'checkpoints';
  const last = millisOf(data.metricsUpdatedAt) ?? 0;
  return now - last < EARLY_READ_SKIP_IF_READ_WITHIN_MS ? 'read_recently' : 'read';
}

/**
 * One early read of a just-published post, run by the task `queueEarlyReads`
 * queued (`/api/internal/metrics/early-read`). The scheduled job's own
 * `refreshOnePost`, so the numbers, history rows and guards are the same, and a
 * TikTok post still holding its publish id gets its video id and link here.
 */
export async function earlyReadNow(postId: string, now: number = Date.now()): Promise<EarlyReadOutcome> {
  const ref = getAdminDb().collection('posts').doc(postId);
  const snap = await ref.get();
  const data = snap.exists ? ((snap.data() ?? {}) as Record<string, unknown>) : undefined;
  const verdict = earlyReadVerdict(data, now);
  if (verdict !== 'read') return verdict;
  const post = hydratePostData(ref, data!);
  const outcome = await refreshOnePost(post, await loadWorkspaceAccounts(post.workspaceId));
  return outcome.status;
}

/** What a manual refresh did for one account. */
export interface ManualRefreshResult {
  accountId: string;
  platform: string;
  /**
   * refreshed: its posts were re-read. resting: refreshed too recently.
   * not_refreshable: X. needs_reconnect: the connection is dead, nothing was
   * read. no_posts: nothing published in the period.
   */
  outcome: 'refreshed' | 'resting' | 'not_refreshable' | 'needs_reconnect' | 'no_posts';
  refreshed: number;
  failed: number;
  /** When it may be refreshed again (ISO); null when it may be now. */
  availableAt: string | null;
}

/** The longest one manual refresh spends reading; posts left over wait for the next one. */
const MANUAL_REFRESH_BUDGET_MS = 25_000;
const MANUAL_REFRESH_CONCURRENCY = 4;

/**
 * Whether an account can be refreshed by hand now. Pure, for the test.
 * A dead connection is not read (every post would fail) and is not put to
 * rest either, so the refresh works the moment it is reconnected.
 */
export function manualRefreshVerdict(
  account: { platform?: string; tokenHealthStatus?: string; metricsRefreshRequestedAt?: unknown },
  now: number,
): { verdict: 'go' | 'resting' | 'not_refreshable' | 'needs_reconnect'; availableAt: number | null } {
  if (!manualRefreshAllowed(account.platform)) return { verdict: 'not_refreshable', availableAt: null };
  if (account.tokenHealthStatus === 'expired' || account.tokenHealthStatus === 'needs_reconnection') {
    return { verdict: 'needs_reconnect', availableAt: null };
  }
  const availableAt = manualRefreshAvailableAt(account.platform, millisOf(account.metricsRefreshRequestedAt), now);
  return availableAt ? { verdict: 'resting', availableAt } : { verdict: 'go', availableAt: null };
}

/**
 * The Refresh button: re-read the newest posts each account published in the
 * period, with the scheduled job's own `refreshOnePost` (same numbers, history
 * rows and guards). One account, one network's accounts, or every active
 * account in the workspace.
 *
 * The rest is claimed per account in a transaction on its
 * `metricsRefreshRequestedAt`, so two readers pressing Refresh read once. It
 * is claimed before reading, so a refresh that fails still rests: a network
 * that just refused is not asked again on the next click.
 */
export async function manualRefreshAccounts(
  workspaceId: string,
  opts: { accountId?: string; platform?: string; from: Date; to: Date; now?: number; budgetMs?: number },
): Promise<ManualRefreshResult[]> {
  const now = opts.now ?? Date.now();
  const deadline = Date.now() + (opts.budgetMs ?? MANUAL_REFRESH_BUDGET_MS);
  const db = getAdminDb();
  const accounts = (await loadWorkspaceAccounts(workspaceId)).filter((a) =>
    opts.accountId ? a.id === opts.accountId : !opts.platform || (a.platform ?? '').toLowerCase() === opts.platform.toLowerCase(),
  );
  // Every account is read at once, each with its own workers and the same
  // deadline: one after the other, the refresh took the sum of the accounts'
  // reads, and the accounts left when the budget ran out were put to rest
  // with nothing read. Each account still reads with its own token at
  // MANUAL_REFRESH_CONCURRENCY.
  const refreshAccount = async (account: SocialAccount): Promise<ManualRefreshResult> => {
    const platform = (account.platform ?? '').toLowerCase();
    const ref = db.collection('social_accounts').doc(account.id);
    const claim = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const v = manualRefreshVerdict((snap.data() ?? {}) as Record<string, unknown>, now);
      if (v.verdict === 'go') tx.update(ref, { metricsRefreshRequestedAt: Timestamp.fromMillis(now) });
      return v;
    });
    const base = { accountId: account.id, platform, refreshed: 0, failed: 0 };
    if (claim.verdict !== 'go') {
      return { ...base, outcome: claim.verdict, availableAt: claim.availableAt ? new Date(claim.availableAt).toISOString() : null };
    }
    const availableAt = new Date(manualRefreshAvailableAt(platform, now, now) ?? now).toISOString();

    // The index the post page's "your usual" read already uses.
    const snap = await db
      .collection('posts')
      .where('accountId', '==', account.id)
      .where('status', '==', 'published')
      .where('workspaceId', '==', workspaceId)
      .orderBy('scheduledFor', 'desc')
      .limit(manualRefreshPostCap(platform) * 2)
      .get();
    const posts = snap.docs
      .filter((d) => !d.data().deletedAt)
      .map((d) => hydratePostData(d.ref, d.data()))
      .filter((p) => {
        const at = toDate(p.publishedAt)?.getTime();
        return at !== undefined && at >= opts.from.getTime() && at <= opts.to.getTime();
      })
      .slice(0, manualRefreshPostCap(platform));
    if (posts.length === 0) return { ...base, outcome: 'no_posts', availableAt };

    let refreshed = 0;
    let failed = 0;
    const queue = [...posts];
    const worker = async () => {
      for (let post = queue.shift(); post && Date.now() < deadline; post = queue.shift()) {
        try {
          const outcome = await refreshOnePost(post, [account]);
          if (outcome.status === 'updated') refreshed++;
          else if (outcome.status === 'failed') failed++;
        } catch (error) {
          // error-reporting: log-only — one post's read failing must not stop
          // the rest; the scheduled refresh reads it again and reports there
          failed++;
          log.warn('manual refresh read failed', {
            job: 'metrics_manual_refresh',
            postId: post.id,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
    };
    await Promise.all(Array.from({ length: MANUAL_REFRESH_CONCURRENCY }, worker));
    log.info('manual refresh', { job: 'metrics_manual_refresh', platform, posts: posts.length, refreshed, failed });
    return { ...base, outcome: 'refreshed', refreshed, failed, availableAt };
  };
  return Promise.all(accounts.map(refreshAccount));
}

async function loadWorkspaceAccounts(workspaceId: string): Promise<SocialAccount[]> {
  const snapshot = await adminDb
    .collection('social_accounts')
    .where('workspaceId', '==', workspaceId)
    .where('isActive', '==', true)
    .get();
  return snapshot.docs.filter(doc => !isSeededAccount(doc.data())).map(doc => {
    const data = doc.data();
    return {
      id: doc.id,
      ...data,
      connectedAt: data.connectedAt?.toDate?.(),
      lastSyncAt: data.lastSyncAt?.toDate?.(),
      expiresAt: data.expiresAt?.toDate?.(),
      lastHealthCheckAt: data.lastHealthCheckAt?.toDate?.(),
    } as SocialAccount;
  });
}

/**
 * Whether the post went out with a video, from its media URLs' extensions.
 * `undefined` when it has media whose type the URL does not reveal, so a
 * fetcher that gates on it can ask rather than guess.
 */
export function postHasVideo(post: Pick<ScheduledPost, 'content'>): boolean | undefined {
  const urls = post.content?.mediaUrls ?? [];
  if (urls.length === 0) return false;
  const kinds = urls.map((u) => {
    try {
      return detectMediaTypeFromPath(decodeURIComponent(u.split('?')[0]));
    } catch {
      // error-reporting: log-only — a malformed URL only costs the hint
      return detectMediaTypeFromPath(u.split('?')[0]);
    }
  });
  if (kinds.includes('video')) return true;
  return kinds.every((k) => k !== null) ? false : undefined;
}

/** Firestore hands back a Timestamp or a Date. */
function toDate(value: unknown): Date | undefined {
  if (value instanceof Date) return value;
  if (value && typeof value === 'object' && 'toDate' in value) {
    const d = (value as { toDate: () => unknown }).toDate();
    return d instanceof Date ? d : undefined;
  }
  return undefined;
}

function hydratePost(doc: FirebaseFirestore.QueryDocumentSnapshot | FirebaseFirestore.DocumentSnapshot): PostWithRef {
  return hydratePostData(doc.ref, doc.data() ?? {});
}

/**
 * A raw post document as the refresh reads it: Firestore Timestamps turned into
 * Dates. Every path into `refreshOnePost` goes through here; `liveReadNow`
 * once spread the raw document instead, so `publishedAt.getTime()` threw in the
 * snapshot write and its first read never stored anything.
 */
export function hydratePostData(
  ref: FirebaseFirestore.DocumentReference,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: Record<string, any>,
): PostWithRef {
  return {
    id: ref.id,
    _ref: ref,
    ...data,
    scheduledFor: data.scheduledFor?.toDate?.() ?? new Date(data.scheduledFor),
    createdAt: data.createdAt?.toDate?.() ?? new Date(data.createdAt),
    updatedAt: data.updatedAt?.toDate?.() ?? new Date(data.updatedAt),
    publishedAt: data.publishedAt?.toDate?.() ?? (data.publishedAt ? new Date(data.publishedAt) : undefined),
    metricsUpdatedAt: data.metricsUpdatedAt?.toDate?.() ?? (data.metricsUpdatedAt ? new Date(data.metricsUpdatedAt) : undefined),
  } as PostWithRef;
}

/**
 * Fetch and update engagement metrics for published posts in an age band.
 *
 * `maxAgeDays` is the oldest a post may be; `minAgeDays` the youngest. Only one
 * schedule uses this today — the 6-hourly job, at 0-30 days — and `minAgeDays`
 * exists for a deliberate one-off operator sweep, not for a second cron.
 *
 * THERE IS DELIBERATELY NO RECURRING LONG-TAIL SWEEP, and it is worth saying
 * why, because adding one is the obvious idea and it was briefly shipped before
 * being removed unapplied.
 *
 * The thing it would fix is real but tiny: past 30 days a post leaves the
 * working set and its lifetime total freezes. Most of a post's lifetime engagement lands in
 * its first two weeks, so a post frozen at day 30 already holds nearly all it will ever earn.
 * Ranking by lifetime engagement therefore misorders only posts that were
 * effectively tied, and a ranking that flips on 2% was not carrying information.
 *
 * The thing it would BREAK is not tiny. `daily-rollup` diffs consecutive
 * snapshots and books the difference on the observation date, so a weekly
 * sample of older posts stacks seven days of engagement onto one day — a
 * recurring artificial spike, every week, in the same daily series the history
 * tools were rewritten to stop fabricating. Trading a 2% ranking distortion for
 * a visible weekly one is a bad trade.
 *
 * It would also aim an unverified risk at an automated loop: LinkedIn does not
 * document how long `memberCreatorPostAnalytics` serves an old post URN, and posts x 4 calls
 * failing weekly would feed `error_buckets`, which feeds
 * PostHog's auto-repair agent.
 *
 * If a long tail is ever wanted, the prerequisite is recording the span each
 * delta covers so the rollup can emit nulls between observations rather than a
 * stacked spike. Do that first, or not at all.
 *
 * The one narrow exception, added 2026-10-12, is not a long tail: posts up to
 * UNMEASURED_MAX_AGE_DAYS old on Instagram or Threads that hold a field the
 * platform has NEVER let us measure (the token lacks Meta's insights
 * permission). It reads nothing the rollup diffs until the first real value
 * arrives, and that value is flagged rebased by `applyMonotonicGuard`, so it
 * contributes no stacked spike. A post leaves the set as soon as it is
 * measured. See `hasUnmeasuredField`.
 *
 * On the ASC ordering below: the query orders `publishedAt` ASC, so a single
 * capped read would drop the NEWEST posts, the only ones still
 * moving, once the window outgrew the cap. It pages through the whole window (PAGE_SIZE) and refreshes
 * newest first. Widening the window still multiplies the working set.
 */
export async function fetchAllPostMetrics(
  maxAgeDays: number = 30,
  minAgeDays: number = 0,
): Promise<MetricsRefreshResult> {
  const result: MetricsRefreshResult = {
    total: 0,
    notDue: 0,
    updated: 0,
    failed: 0,
    skipped: 0,
    truncated: false,
    deferred: 0,
    xDeferred: 0,
    unmeasuredTail: 0,
    errors: [],
    skipReasons: {},
    unreadable: {},
  };

  // Query published posts inside the age band. `maxAgeDays` bounds how far
  // back we look; `minAgeDays` excludes posts the other schedule owns.
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - maxAgeDays);

  // A range on the same field the query already orders by, so it is served by
  // the existing (status ASC, publishedAt ASC) COLLECTION_GROUP index — no new
  // index, and no risk of the silent zero-row failure the ASC comment below
  // describes.
  const youngestDate = minAgeDays > 0 ? new Date() : null;
  if (youngestDate) youngestDate.setDate(youngestDate.getDate() - minAgeDays);

  // `posts` is a root-level collection; the collection-group query matches it
  // and keeps working if posts are ever nested.
  //
  // Bounded so a large corpus cannot run past the 600s Cloud Run deadline
  // mid-loop. A silently truncated run leaves gaps in metrics_history, which is
  // exactly what the daily-rollup fallback ladder has to paper over — so when
  // the cap is hit, say so loudly.
  let query = adminDb
    .collectionGroup('posts')
    .where('status', '==', 'published')
    .where('publishedAt', '>=', cutoffDate)
    // ASC deliberately: the declared composite index is
    // (status ASC, publishedAt ASC) at COLLECTION_GROUP scope, and a DESC
    // ordering is NOT served by it — verified against prd, where the DESC form
    // returns zero rows with no error, which would silently turn this cron into
    // a no-op. Do not "improve" this to desc without adding the index first.
    .orderBy('publishedAt', 'asc');

  if (youngestDate) query = query.where('publishedAt', '<=', youngestDate);

  const posts: PostWithRef[] = [];
  let cursor: FirebaseFirestore.QueryDocumentSnapshot | undefined;
  for (;;) {
    const page = await (cursor ? query.startAfter(cursor) : query).limit(PAGE_SIZE).get();
    posts.push(...page.docs.map(hydratePost));
    if (page.docs.length < PAGE_SIZE) break;
    if (posts.length >= MAX_POSTS_PER_RUN) {
      result.truncated = true;
      break;
    }
    cursor = page.docs[page.docs.length - 1];
  }

  // Past the window, only posts with a field their platform has never let us
  // measure (see UNMEASURED_MAX_AGE_DAYS). The regular 6-hourly run only: an
  // operator sweep with its own band does not need this. Same index as above,
  // filtered in memory because "has a never-measured field" is not queryable.
  if (minAgeDays === 0 && maxAgeDays < UNMEASURED_MAX_AGE_DAYS) {
    const tailCutoff = new Date();
    tailCutoff.setDate(tailCutoff.getDate() - UNMEASURED_MAX_AGE_DAYS);
    const tail = await adminDb
      .collectionGroup('posts')
      .where('status', '==', 'published')
      .where('publishedAt', '>=', tailCutoff)
      .where('publishedAt', '<', cutoffDate)
      .orderBy('publishedAt', 'asc')
      .limit(TAIL_LIMIT)
      .get();
    const unmeasured = tail.docs.map(hydratePost).filter(hasUnmeasuredField);
    result.unmeasuredTail = unmeasured.length;
    posts.push(...unmeasured);
  }
  result.total = posts.length;
  // Newest first, so a run cut short by RUN_BUDGET_MS defers the posts that
  // have stopped moving rather than the ones still collecting engagement.
  posts.sort((a, b) => (b.publishedAt?.getTime() ?? 0) - (a.publishedAt?.getTime() ?? 0));
  if (result.truncated) {
    log.warn('post cap hit; newest posts past the cap not refreshed this tick', {
      job: 'metrics_refresh',
      cap: MAX_POSTS_PER_RUN,
      max_age_days: maxAgeDays,
      min_age_days: minAgeDays,
    });
  }

  const now = new Date();
  // Promises, not values: posts of one workspace refresh concurrently, and the
  // second must wait on the first one's read rather than issue its own.
  const accountsByWorkspace = new Map<string, Promise<SocialAccount[]>>();
  const workspaceAccounts = (workspaceId: string): Promise<SocialAccount[]> => {
    let accounts = accountsByWorkspace.get(workspaceId);
    if (!accounts) {
      accounts = loadWorkspaceAccounts(workspaceId);
      accountsByWorkspace.set(workspaceId, accounts);
    }
    return accounts;
  };
  // Pass 1, serial and cheap: which posts are due on this tick.
  const due: PostWithRef[] = [];
  for (const post of posts) {
    /**
     * Soft-deleted posts still match the query and were still being fetched
     * every tick — burning platform quota on content the user removed, and
     * appending `metrics_history` rows for it.
     *
     * Filtered HERE and not in the query on purpose. `.where('deletedAt', '==',
     * null)` looks equivalent and is a trap: Firestore does not index absent
     * fields, so that predicate matches only documents where `deletedAt` is
     * EXPLICITLY null and silently drops every post that was never deleted —
     * which is all of them. Same reasoning as the read path in
     * `src/lib/metrics/performance.ts`.
     */
    if ((post as ScheduledPost & { deletedAt?: unknown }).deletedAt) {
      result.skipped++;
      result.skipReasons.deleted = (result.skipReasons.deleted ?? 0) + 1;
      continue;
    }

    // Skip posts whose tier does not want a refresh yet. Cheap check, and it is
    // what turns ~120 fetches per post lifetime into ~29.
    const platform = (post as ScheduledPost & { platform?: string }).platform;
    const isDue = usesCheckpoints(platform)
      ? isCheckpointDue(post.publishedAt, post.metricsUpdatedAt, now)
      : isRefreshDue(post.publishedAt, post.metricsUpdatedAt, now);
    if (!isDue) {
      result.notDue++;
      continue;
    }
    due.push(post);
  }

  // X bills every read: past MAX_X_READS_PER_RUN, the newest X posts go first
  // and the rest wait for the next tick (see refresh-cadence.ts).
  const dueX = due.filter((p) => (p as ScheduledPost & { platform?: string }).platform === 'x');
  if (dueX.length > MAX_X_READS_PER_RUN) {
    const published = (p: PostWithRef) => p.publishedAt?.getTime() ?? 0;
    const keep = new Set(dueX.sort((a, b) => published(b) - published(a)).slice(0, MAX_X_READS_PER_RUN));
    result.xDeferred = dueX.length - keep.size;
    for (let i = due.length - 1; i >= 0; i--) {
      if ((due[i] as ScheduledPost & { platform?: string }).platform === 'x' && !keep.has(due[i])) due.splice(i, 1);
    }
    log.info('x reads deferred to the next run', { job: 'metrics_refresh', deferred: result.xDeferred, cap: MAX_X_READS_PER_RUN });
  }

  // Pass 2: refresh the due posts concurrently. One post takes ~1.1s, almost
  // all of it waiting on a platform API, so one at a time could not finish the due posts
  // inside RUN_BUDGET_MS.
  const startedAt = Date.now();
  const outOfTime = () => Date.now() - startedAt > RUN_BUDGET_MS;
  const global = createSemaphore(REFRESH_CONCURRENCY);
  const byPlatform = new Map<string, PostWithRef[]>();
  for (const post of due) {
    const platform = (post as ScheduledPost & { platform?: string }).platform ?? 'unknown';
    byPlatform.set(platform, [...(byPlatform.get(platform) ?? []), post]);
  }

  const refreshOne = async (post: PostWithRef) => {
    const outcome = await refreshOnePost(post, await workspaceAccounts(post.workspaceId));
    if (outcome.status === 'updated') result.updated++;
    else if (outcome.status === 'failed') result.failed++;
    else {
      result.skipped++;
      const reason = outcome.skipReason ?? 'unspecified';
      result.skipReasons[reason] = (result.skipReasons[reason] ?? 0) + 1;
    }
    for (const key of outcome.unreadable ?? []) {
      result.unreadable[key] = (result.unreadable[key] ?? 0) + 1;
    }
    result.errors.push(...outcome.errors);
  };

  // Each platform drains its own queue (newest first, the order `due` kept)
  // with at most PLATFORM_CONCURRENCY workers, all of them sharing the global
  // limit. A platform's quota is per app, so its share stays bounded however
  // many of its posts are due.
  const worker = async (queue: PostWithRef[]) => {
    for (let post = queue.shift(); post; post = queue.shift()) {
      if (outOfTime()) {
        queue.unshift(post);
        return;
      }
      await global.acquire();
      try {
        await refreshOne(post);
      } finally {
        global.release();
      }
      // Small delay between one worker's posts to spread API load.
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  };
  await Promise.all(
    [...byPlatform.entries()].flatMap(([platform, queue]) =>
      Array.from({ length: PLATFORM_CONCURRENCY[platform] ?? DEFAULT_PLATFORM_CONCURRENCY }, () => worker(queue)),
    ),
  );

  result.deferred = [...byPlatform.values()].reduce((n, queue) => n + queue.length, 0);
  if (result.deferred > 0) {
    result.truncated = true;
    log.warn('run budget spent; oldest due posts left for the next tick', {
      job: 'metrics_refresh',
      budget_ms: RUN_BUDGET_MS,
      deferred: result.deferred,
    });
  }

  log.info('metrics refresh finished', {
    job: 'metrics_refresh',
    max_age_days: maxAgeDays,
    matched: result.total,
    due: result.total - result.notDue,
    updated: result.updated,
    failed: result.failed,
    skipped: result.skipped,
  });

  return result;
}

/** Pull the platform-side postId out of a platformStatus entry. */
function extractPostIdFromStatus(
  status: string | { status: string; postId?: string },
): string | undefined {
  if (typeof status === 'string') return undefined;
  if (status.status !== 'success') return undefined;
  return (status as PlatformSuccess).postId;
}
