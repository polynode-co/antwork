import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import { verifyCloudSchedulerRequest } from '@/lib/cron-auth';
import type { PostMetrics } from '@/types/database';
import { serverErrorResponse } from '@/lib/api-error';
import { reportServerError } from '@/lib/server-error-reporting';
import { log } from '@/lib/log';
import { CUMULATIVE_METRIC_FIELDS } from '@/lib/platforms/common/metrics-fetch';
import { takeFollowerSnapshots, type FollowerSnapshotRun } from '@/lib/metrics/follower-snapshots';
import { runXSpendEstimate, type XSpendEstimate } from '@/lib/platforms/x/spend-estimate';
import { dailyDelta, OPTIONAL_METRIC_FIELDS } from '@/lib/metrics/daily-delta';
import {
  computeAndStoreBenchmark,
  loadBenchmarkPool,
  type BenchmarkRun,
  type PooledWorkspace,
} from '@/lib/best-times/server';
import { computeAndSendContentBenchmarks, type ContentBenchmarkRun } from '@/lib/content-benchmarks/server';

/**
 * The single home for per-post engagement snapshots.
 *
 * Was `posts/{id}/metrics_history/{date}` — a subcollection, which the PostHog
 * Firebase warehouse source cannot reach: it syncs collections, and a
 * subcollection is only addressable by collection-group query. Keeping both a
 * subcollection and a flat mirror meant two writes, two cascades and two
 * shapes for one fact, so the flat collection is now the only one.
 *
 * One document per (post, platform, day), id `${postId}_${platform}_${date}`,
 * holding the post's CUMULATIVE lifetime counters as of that day. This rollup
 * is what turns them into per-day deltas.
 */
const SNAPSHOTS = 'post_metric_snapshots';


export const dynamic = 'force-dynamic';

const adminDb = getAdminDb();

/**
 * Daily metrics rollup endpoint.
 *
 * Called by Cloud Scheduler once per day (e.g. 00:05 UTC) AFTER the regular
 * metrics refresh has run for the previous day. For each workspace, this
 * computes engagement that actually happened on yesterday by diffing
 * yesterday's metrics_history snapshots against the day before, then writes
 * a single rollup doc per workspace at:
 *
 *   workspaces/{workspaceId}/daily_metrics/{YYYY-MM-DD}
 *
 * The dashboard chart reads from these rollups instead of summing post
 * lifetime metrics by publish date — so the timeline reflects real activity
 * per day, not where the posts were originally published.
 */
export async function GET(request: NextRequest) {
  try {
    if (!(await verifyCloudSchedulerRequest())) {
      return NextResponse.json(
        { error: 'Unauthorized - must be called from Cloud Scheduler' },
        { status: 401 }
      );
    }

    const searchParams = request.nextUrl.searchParams;

    // Allow override of the target date for backfills (?date=YYYY-MM-DD).
    // Default: yesterday in UTC.
    // Pass ?days=N to backfill the last N days (ending at targetDate or yesterday).
    let targetDate: string;
    const dateParam = searchParams.get('date');
    if (dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
      targetDate = dateParam;
    } else {
      const yesterday = new Date();
      yesterday.setUTCDate(yesterday.getUTCDate() - 1);
      targetDate = yesterday.toISOString().split('T')[0];
    }

    const backfillDays = Math.max(1, Math.min(parseInt(searchParams.get('days') || '1', 10) || 1, 90));
    if (backfillDays > 1) {
      const results: Array<{ date: string; workspaces: number; posts: number; error?: string }> = [];
      for (let i = backfillDays - 1; i >= 0; i--) {
        const d = new Date(targetDate + 'T00:00:00Z');
        d.setUTCDate(d.getUTCDate() - i);
        const dateKey = d.toISOString().split('T')[0];
        try {
          const inner = await runRollupForDate(dateKey);
          results.push({ date: dateKey, workspaces: inner.workspacesProcessed, posts: inner.postsProcessed });
        } catch (err) {
          // error-reporting: log-only — per-item inside a batch; the failure is
          // recorded in the response body
          results.push({ date: dateKey, workspaces: 0, posts: 0, error: err instanceof Error ? err.message : String(err) });
        }
      }
      const failedDates = results.filter(r => r.error);
      log.info('cron run completed', {
        event: 'cron_run_completed',
        job: 'daily_rollup',
        backfill: true,
        days: backfillDays,
        attempted: results.length,
        updated: results.length - failedDates.length,
        failed: failedDates.length,
        workspaces: results.reduce((n, r) => n + r.workspaces, 0),
        ...(results.length > 0
          ? { failure_rate_pct: Math.round((failedDates.length / results.length) * 1000) / 10 }
          : {}),
      });

      // A backfill that failed on every date returned 200 with the failures
      // buried in the response body, which nothing reads.
      if (failedDates.length === results.length) {
        await reportServerError(
          new Error(`Daily rollup backfill failed on all ${results.length} dates`),
          'cron.daily_rollup.no_progress',
          { days: backfillDays },
        );
      }

      return NextResponse.json({ success: true, backfill: true, days: backfillDays, results });
    }

    const result = await runRollupForDate(targetDate);

    // `attempted`/`updated` are named to match the metrics_refresh line so one
    // set of log-based metrics covers both jobs. A rollup that found no
    // snapshots attempted nothing, which is what `no_snapshots` records.
    log.info('cron run completed', {
      event: 'cron_run_completed',
      job: 'daily_rollup',
      backfill: false,
      target_date: result.targetDate,
      attempted: result.postsProcessed,
      updated: result.workspacesProcessed,
      failed: 0,
      workspaces: result.workspacesProcessed,
      posts: result.postsProcessed,
      // Emitted on this path too, not just the backfill branch. Without it the
      // cron failure-rate metric only ever carried metrics_refresh during normal
      // operation, so daily_rollup was invisible to that alert. This path cannot
      // partially fail — runRollupForDate either completes or throws — so the
      // rate is 0 or the line never gets written at all, which is what the
      // absence of a run is for. Omitted when nothing was processed, matching
      // metrics_refresh: an idle day contributes no point rather than a zero.
      ...(result.postsProcessed > 0 ? { failure_rate_pct: 0 } : {}),
      // True when metrics_history held nothing for the target date at all,
      // which means the upstream refresh cron did not run or wrote nothing.
      no_snapshots: Boolean(result.message),
    });

    // Account follower counts ride on this once-a-day job rather than a
    // scheduler of their own. Only on the scheduled run: a `?date=` backfill
    // cannot read yesterday's follower count, the platforms only answer for now.
    let followers: FollowerSnapshotRun | { error: string } | undefined;
    if (!dateParam) followers = await runFollowerSnapshots();

    // The pooled benchmarks ride here too, once a night, on one read of the
    // posts: best times, and the anonymised content benchmarks.
    let bestTimes: BenchmarkRun | { error: string } | undefined;
    let contentBenchmarks: ContentBenchmarkRun | { error: string } | undefined;
    if (!dateParam) {
      const pool = await runBenchmarkPool();
      if ('error' in pool) {
        bestTimes = pool;
        contentBenchmarks = pool;
      } else {
        bestTimes = await runBestTimeBenchmark(pool.workspaces);
        contentBenchmarks = await runContentBenchmarks(pool.workspaces);
      }
    }

    // And the X spend estimate, which warns before the X spend cap is hit.
    let xSpend: XSpendEstimate | { error: string } | undefined;
    if (!dateParam) xSpend = await runXSpend();

    return NextResponse.json({ success: true, ...result, followers, bestTimes, contentBenchmarks, xSpend });
  } catch (error) {
    return serverErrorResponse(error, 'api.cron.daily_rollup', {
      body: {
        error: 'Failed to compute daily rollup',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
    });
  }
}

/**
 * Never fails the rollup it rides on. A run that could not even list the
 * accounts is our code or our database, so it is an `$exception`, with a
 * constant fingerprint; a platform refusing one account is in the snapshot.
 */
async function runFollowerSnapshots(): Promise<FollowerSnapshotRun | { error: string }> {
  try {
    return await takeFollowerSnapshots();
  } catch (error) {
    await reportServerError(error, 'cron.follower_snapshots.failed', {});
    return { error: 'follower snapshots failed' };
  }
}

/** Same contract as the follower snapshots: never fails the rollup. */
async function runBenchmarkPool(): Promise<{ workspaces: PooledWorkspace[] } | { error: string }> {
  try {
    return { workspaces: await loadBenchmarkPool() };
  } catch (error) {
    await reportServerError(error, 'cron.benchmark_pool.failed', {});
    return { error: 'benchmark pool failed to load' };
  }
}

/** Same contract as the follower snapshots: never fails the rollup. */
async function runBestTimeBenchmark(pool: PooledWorkspace[]): Promise<BenchmarkRun | { error: string }> {
  try {
    return await computeAndStoreBenchmark(pool);
  } catch (error) {
    await reportServerError(error, 'cron.best_time_benchmark.failed', {});
    return { error: 'best-time benchmark failed' };
  }
}

/** Same contract as the follower snapshots: never fails the rollup. */
async function runContentBenchmarks(pool: PooledWorkspace[]): Promise<ContentBenchmarkRun | { error: string }> {
  try {
    const run = await computeAndSendContentBenchmarks(pool);
    log.info('content benchmarks computed', { job: 'content_benchmarks', ...run });
    return run;
  } catch (error) {
    await reportServerError(error, 'cron.content_benchmarks.failed', {});
    return { error: 'content benchmarks failed' };
  }
}

/** Same contract as the follower snapshots: never fails the rollup. */
async function runXSpend(): Promise<XSpendEstimate | { error: string }> {
  try {
    return await runXSpendEstimate();
  } catch (error) {
    await reportServerError(error, 'cron.x_spend_estimate.failed', {});
    return { error: 'x spend estimate failed' };
  }
}

async function runRollupForDate(targetDate: string): Promise<{
  targetDate: string;
  prevDate: string;
  workspacesProcessed: number;
  postsProcessed: number;
  message?: string;
}> {
  const prevDate = (() => {
    const d = new Date(targetDate + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().split('T')[0];
  })();

  log.info('computing rollups', { job: 'daily_rollup', target_date: targetDate, prev_date: prevDate });

  // A plain collection query now, not a collection-group one. The old form
  // needed a COLLECTION_GROUP-scoped index and carried the ASC-only trap that
  // returns zero rows with no error.
  const targetSnapshot = await adminDb
    .collection(SNAPSHOTS)
    .where('date', '==', targetDate)
    .get();

  if (targetSnapshot.empty) {
    return {
      targetDate,
      prevDate,
      workspacesProcessed: 0,
      postsProcessed: 0,
      message: `No ${SNAPSHOTS} rows found for target date`,
    };
  }

  interface SnapshotRow {
    postId: string;
    workspaceId: string;
    platforms: Record<string, PostMetrics>;
    /**
     * Per platform, the counters that changed meaning since the previous
     * snapshot and so must not be diffed against it. Written by
     * metrics-refresh-service when a fetcher reports a different `basis`.
     */
    rebased?: Record<string, string[]> | null;
    /**
     * Per platform, the counters carried forward from the previous snapshot
     * because this read failed or came back lower. Their delta is 0 BY
     * CONSTRUCTION, so without this the rollup cannot tell a failed read from
     * a genuinely still day — and neither can anything reading the rollup.
     */
    degraded?: Record<string, string[]> | null;
    /**
     * Per platform, what its reach counter counts — `impressions`, `views`,
     * `reach`, `reach_30d`. Written by metrics-refresh-service from the
     * fetcher's own `basis`.
     */
    basis?: Record<string, Record<string, string>> | null;
  }

  /** Pull just the metric numbers out of a flat snapshot document. */
  function metricsFrom(data: Record<string, unknown>): PostMetrics {
    const out: Record<string, number> = {};
    for (const field of CUMULATIVE_METRIC_FIELDS) {
      const value = data[field];
      if (typeof value === 'number') out[field] = value;
    }
    // Cast through unknown: a snapshot legitimately omits fields the platform
    // does not report (Pinterest likes, YouTube shares), which is the whole
    // point of leaving them absent rather than writing a fabricated 0. The
    // diffing below reads every field as `?? 0`, so an absent key is a 0 delta.
    return out as unknown as PostMetrics;
  }

  /**
   * Regroup per-(post, platform) rows into one entry per post.
   *
   * The flat collection stores a row per platform; the diffing below has always
   * worked on a per-post map keyed by platform. Rebuilding that shape here
   * keeps the delta logic — the most load-bearing code in this pipeline, and
   * the source of the phantom-spike bug — byte-for-byte unchanged.
   */
  const byWorkspace: Record<string, SnapshotRow[]> = {};
  const rowByPost = new Map<string, SnapshotRow>();
  for (const doc of targetSnapshot.docs) {
    const data = doc.data() as Record<string, unknown>;
    const workspaceId = data.workspaceId as string | undefined;
    const postId = data.postId as string | undefined;
    const platform = data.platform as string | undefined;
    if (!workspaceId || !postId || !platform) continue;
    // Backfilled rows for a platform the post no longer publishes to — kept as
    // history, never counted. The web analytics series already skips them
    // (`account-series.ts`); the rollup did not, so a post moved from
    // TikTok to LinkedIn kept adding TikTok numbers to the workspace's days.
    if (data.isBoundPlatform === false) continue;

    let row = rowByPost.get(postId);
    if (!row) {
      row = { postId, workspaceId, platforms: {}, rebased: {}, basis: {}, degraded: {} };
      rowByPost.set(postId, row);
      if (!byWorkspace[workspaceId]) byWorkspace[workspaceId] = [];
      byWorkspace[workspaceId].push(row);
    }

    row.platforms[platform] = metricsFrom(data);
    const degradedFields = data.degradedFields as string[] | null | undefined;
    if (degradedFields?.length) (row.degraded ??= {})[platform] = degradedFields;
    const rebasedFields = data.rebasedFields as string[] | null | undefined;
    if (rebasedFields?.length) (row.rebased ??= {})[platform] = rebasedFields;
    const reachBasis = data.reachBasis as string | undefined;
    if (reachBasis) (row.basis ??= {})[platform] = { impressions: reachBasis };
  }

  let workspacesWritten = 0;
  let totalPostsProcessed = 0;

  for (const workspaceId of Object.keys(byWorkspace)) {
    const rows: SnapshotRow[] = byWorkspace[workspaceId];
    const platformTotals: Record<string, PostMetrics> = {};
    const totals: PostMetrics = { likes: 0, comments: 0, shares: 0, impressions: 0 };
    /**
     * The reach basis each platform reported today, and the distinct set of
     * them across the workspace.
     *
     * `totals.impressions` used to add LinkedIn impressions to TikTok views to
     * Pinterest's rolling 30-day reach and present one number. Those are
     * different quantities; their sum is not a quantity at all. When more than
     * one basis appears the daily total is written as null and the per-platform
     * rows — which are each internally consistent — carry the answer instead.
     * This is the same rule `get_performance` and the analytics KPI row already
     * apply; the rollup was the one place still summing across bases.
     */
    const basisByPlatform: Record<string, string> = {};
    const basesSeen = new Set<string>();
    // Union across the day's posts, per platform.
    const degradedByPlatform: Record<string, Set<string>> = {};
    const rebasedByPlatform: Record<string, Set<string>> = {};

    // Resolve a baseline snapshot per post to diff against. The naive
    // "yesterday's doc" breaks whenever a snapshot day is missing (refresh
    // cron outage, per-post API failure, on-demand refresh of a post older
    // than the cron's 30-day window): the diff base becomes {} and the post's
    // ENTIRE cumulative lifetime metrics get re-counted as one day's
    // engagement. That's the inflation behind platform-breakdown totals that
    // dwarf the per-post numbers. Fallback ladder:
    //   1. prevDate snapshot (the normal case)
    //   2. most recent snapshot BEFORE targetDate (gap: the whole gap's
    //      engagement lands on targetDate — late, but counted once)
    //   3. no prior snapshot at all: count the full value only when the post
    //      is genuinely new (published <48h before targetDate). An old post
    //      entering tracking late would otherwise dump its lifetime totals
    //      into a single arbitrary day.
    const baselines: Array<Record<string, PostMetrics> | null> = await Promise.all(
      rows.map(async (row: SnapshotRow) => {
        const postRef = adminDb.collection('posts').doc(row.postId);
        const platforms = Object.keys(row.platforms);

        /**
         * The ladder, now resolved PER PLATFORM rather than per post.
         *
         * The subcollection stored one doc per day holding every platform, so a
         * single lookup answered for all of them. The flat collection is one
         * doc per platform, which is strictly better here: a post whose
         * LinkedIn read succeeded yesterday and whose X read failed used to
         * share one baseline, and now each resolves independently.
         */
        const resolved: Record<string, PostMetrics> = {};
        let anyFound = false;

        await Promise.all(
          platforms.map(async (platform) => {
            // 1. Yesterday. A direct doc get — the deterministic id keeps this
            //    O(1), exactly as the dated subcollection doc was.
            const prevSnap = await adminDb
              .collection(SNAPSHOTS)
              .doc(`${row.postId}_${platform}_${prevDate}`)
              .get()
              // error-reporting: log-only — a missing prior snapshot is the
              // first-run case, which the null branch handles
              .catch(() => null);
            if (prevSnap?.exists) {
              resolved[platform] = metricsFrom(prevSnap.data() as Record<string, unknown>);
              anyFound = true;
              return;
            }

            // 2. The most recent snapshot before today. Served by the
            //    (postId, platform, date DESC) composite index.
            const prior = await adminDb
              .collection(SNAPSHOTS)
              .where('postId', '==', row.postId)
              .where('platform', '==', platform)
              .where('date', '<', targetDate)
              .orderBy('date', 'desc')
              .limit(1)
              .get()
              // error-reporting: log-only — same first-run case as above
              .catch(() => null);
            if (prior && !prior.empty) {
              resolved[platform] = metricsFrom(prior.docs[0].data() as Record<string, unknown>);
              anyFound = true;
            }
          }),
        );

        if (anyFound) return resolved;

        // 3. First snapshot ever for this post.
        // error-reporting: log-only — a missing prior snapshot is the first-run
        // case, which the null branch handles
        const postDoc = await postRef.get().catch(() => null);
        const publishedAt: Date | null = postDoc?.exists
          ? (postDoc.data()?.publishedAt?.toDate?.() ?? null)
          : null;
        const targetMs = new Date(targetDate + 'T00:00:00Z').getTime();
        const isNewPost =
          publishedAt != null && targetMs - publishedAt.getTime() < 48 * 60 * 60 * 1000;
        // {} ⇒ full value counts as day-one engagement; null ⇒ skip the post.
        return isNewPost ? {} : null;
      })
    );

    rows.forEach((row: SnapshotRow, i: number) => {
      const baseline = baselines[i];
      if (baseline === null) {
        // Old post with no tracking history — nothing attributable to this day.
        totalPostsProcessed++;
        return;
      }
      const prevPlatforms: Record<string, PostMetrics> = baseline;

      for (const [platform, todayMetricsRaw] of Object.entries(row.platforms)) {
        const todayMetrics: PostMetrics = todayMetricsRaw as PostMetrics;
        // Undefined only for a genuinely new post (baseline `{}`), whose whole
        // value is its first day.
        const baselineRow = prevPlatforms[platform] as PostMetrics | undefined;

        /**
         * Counters that changed meaning between the two snapshots.
         *
         * Diffing them would book the difference between two different
         * quantities as a day's engagement. Instagram is the live case: every
         * post has `impressions: 0` stored from the retired metric, so the
         * first `views` read is a jump from 0 to the post's whole lifetime.
         * That is precisely the phantom spike the monotonic guard exists to
         * prevent, so the rebased field contributes 0 for this one day and
         * resumes diffing normally tomorrow.
         */
        const rebasedHere = new Set<string>(
          (row.rebased as Record<string, string[]> | null | undefined)?.[platform] ?? [],
        );
        // `dailyDelta` also zeroes an optional field the baseline never had
        // (link clicks on a post published before they were collected).
        const delta = dailyDelta(todayMetrics, baselineRow, rebasedHere);

        // What this platform's reach number counts today. `impressions` is the
        // default only because that is what a fetcher reporting no basis means.
        const reachBasis = row.basis?.[platform]?.impressions ?? 'impressions';
        basisByPlatform[platform] = reachBasis;
        basesSeen.add(reachBasis);

        for (const field of row.degraded?.[platform] ?? []) {
          (degradedByPlatform[platform] ??= new Set()).add(field);
        }
        for (const field of rebasedHere) {
          (rebasedByPlatform[platform] ??= new Set()).add(field);
        }

        const bucket =
          platformTotals[platform] ??
          ({ likes: 0, comments: 0, shares: 0, impressions: 0 } as PostMetrics);
        bucket.likes = (bucket.likes ?? 0) + (delta.likes ?? 0);
        bucket.comments = (bucket.comments ?? 0) + (delta.comments ?? 0);
        bucket.shares = (bucket.shares ?? 0) + (delta.shares ?? 0);
        bucket.impressions = (bucket.impressions ?? 0) + (delta.impressions ?? 0);
        for (const field of OPTIONAL_METRIC_FIELDS) {
          const d = delta[field];
          if (d != null) bucket[field] = (bucket[field] ?? 0) + d;
        }
        platformTotals[platform] = bucket;

        totals.likes = (totals.likes ?? 0) + (delta.likes ?? 0);
        totals.comments = (totals.comments ?? 0) + (delta.comments ?? 0);
        totals.shares = (totals.shares ?? 0) + (delta.shares ?? 0);
        totals.impressions = (totals.impressions ?? 0) + (delta.impressions ?? 0);
      }
      totalPostsProcessed++;
    });

    const rollupRef = adminDb
      .collection('workspaces')
      .doc(workspaceId)
      .collection('daily_metrics')
      .doc(targetDate);

    // Likes, comments and shares mean the same thing everywhere, so they sum.
    // Reach does not — see `basesSeen` above.
    const mixedBases = basesSeen.size > 1;
    // Deliberately NOT typed `PostMetrics`: that type says `impressions: number`,
    // and the whole point here is that on a mixed-basis day there is no number
    // to report. Widening `PostMetrics` itself would push the null into every
    // per-post metric in the codebase, which is not true — a single post's
    // impressions always have exactly one basis.
    const dailyTotals: Omit<PostMetrics, 'impressions'> & { impressions: number | null } = {
      ...totals,
      impressions: mixedBases ? null : (totals.impressions ?? 0),
    };

    await rollupRef.set(
      {
        date: targetDate,
        platforms: platformTotals,
        totals: dailyTotals,
        // Per-platform reach basis, and the set for the day. A consumer that
        // wants one reach number can pick a platform; it cannot be handed a
        // sum that does not exist.
        basis: basisByPlatform,
        bases: Array.from(basesSeen).sort(),
        mixedBases,
        // A 0 in `platforms.<p>.<field>` is only a measurement if the field is
        // absent from both of these.
        degraded: Object.fromEntries(
          Object.entries(degradedByPlatform).map(([p, set]) => [p, Array.from(set).sort()])
        ),
        rebased: Object.fromEntries(
          Object.entries(rebasedByPlatform).map(([p, set]) => [p, Array.from(set).sort()])
        ),
        postCount: rows.length,
        recordedAt: Timestamp.now(),
      },
      { merge: true }
    );

    workspacesWritten++;
  }

  log.info('rollup date done', {
    job: 'daily_rollup',
    target_date: targetDate,
    workspaces: workspacesWritten,
    posts: totalPostsProcessed,
  });

  return {
    targetDate,
    prevDate,
    workspacesProcessed: workspacesWritten,
    postsProcessed: totalPostsProcessed,
  };
}
