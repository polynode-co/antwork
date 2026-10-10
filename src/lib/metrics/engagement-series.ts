import { getAdminDb } from '@/lib/firebase-admin';

/**
 * Engagement EARNED per day, from the per-post snapshot series.
 *
 * The analytics page's impressions chart once attributed a post's entire
 * lifetime impressions to the day it was PUBLISHED, because the only numbers it
 * had were lifetime totals — a publish-date histogram, not a time series. It now
 * plots this series' `estimatedReach` (see `daily-impressions.ts`).
 *
 * `post_metric_snapshots` holds one cumulative reading per
 * (post, platform, day), so the difference between consecutive readings is what
 * that post actually earned in between. That is the chart people expect from an
 * analytics page and the product has never had.
 *
 * Three rules this follows, all of them the same rules the rest of
 * `src/lib/metrics/` already applies:
 *
 *  - **A day with no reading is null, not zero.** Refresh tiers sample a post
 *    every ~68 hours once it is a week old, so most days for most posts have no
 *    observation. Drawing those as zero invents a measurement.
 *  - **A multi-day gap is NOT amortised.** A delta spanning three days is
 *    reported on the day it was observed, with `spanDays: 3`. Dividing it by
 *    three would fabricate two readings that were never taken.
 *  - **Reach is not summed across bases.** LinkedIn impressions, TikTok views
 *    and Pinterest's rolling 30-day reach are different quantities. A day whose
 *    posts span more than one basis reports `impressions: null` and says which
 *    bases it saw, exactly as `get_performance` and the KPI row do.
 */

/** Widest sampling interval the refresh tiers use, plus room for a late tick. */
const BASELINE_LOOKBACK_DAYS = 8;

export interface EngagementDay {
  /** UTC calendar day, YYYY-MM-DD. */
  date: string;
  /** likes + comments + shares earned this day. Null when nothing was observed. */
  engagement: number | null;
  /** Reach earned this day. Null when unobserved, or when the day mixed bases. */
  impressions: number | null;
  /** The single reach basis this day's number is in, when there is one. */
  reachBasis: string | null;
  /**
   * How many days the largest contributing observation covers.
   *
   * 1 is a clean daily reading. Anything higher means the sampling tier skipped
   * days and this bar carries all of them — draw it as a point, not a bar in a
   * continuous series.
   */
  spanDays: number;
  /**
   * Distinct posts that EARNED engagement this day.
   *
   * Not posts published, and not posts that merely had a reading. A day can
   * sample twenty posts and report `posts: 2` because eighteen were flat.
   */
  posts: number;
  /**
   * True when at least one component of this day's total was unreadable —
   * carried forward from a failed read, or rebased because the counter changed
   * meaning.
   *
   * The total still reports what WAS measured, matching `sumCells`, which sums
   * the measurable cells and returns null only when none of them are. But a
   * partial sum presented as a whole one is the exact failure this pipeline
   * keeps producing, so the bar is marked rather than silently short.
   */
  degraded: boolean;
  /**
   * Reach earned this day by posts whose account has no platform figure for
   * the day (see `exactReachFrom`), summed across bases. Null when none of
   * them were observed.
   *
   * The "Impressions by day" chart's estimate, for accounts whose platform has
   * no daily figure of its own. Summed across bases like the KPI row's total,
   * which the chart labels the same way; `impressions` above keeps the
   * one-basis rule for the engagement chart.
   */
  estimatedReach: number | null;
  /** Widest span among the readings in `estimatedReach`; 0 when there are none. */
  estimatedSpanDays: number;
  /**
   * Engagement earned this day by posts whose account has no platform figure
   * for the day (see `exactEngagementFrom`). Null when none of them earned a
   * readable delta. With no `exactEngagementFrom` it equals `engagement`.
   */
  estimatedEngagement: number | null;
  /** Widest span among the readings in `estimatedEngagement`. */
  estimatedEngagementSpanDays: number;
  /** `posts`, restricted to the readings in `estimatedEngagement`. */
  estimatedPosts: number;
  /** `degraded`, restricted to the readings in `estimatedEngagement`. */
  estimatedDegraded: boolean;
}

interface SnapshotDoc {
  postId?: string;
  accountId?: string;
  platform?: string;
  date?: string;
  /**
   * Days between the post's publish date and this reading.
   *
   * `0` identifies a post's own publish day, which is the one day where the
   * previous reading is known without having taken it: a post has earned
   * nothing the instant it goes out. See the zero baseline below.
   */
  ageDays?: number;
  reachBasis?: string;
  degradedFields?: string[] | null;
  rebasedFields?: string[] | null;
  likes?: number;
  comments?: number;
  shares?: number;
  impressions?: number;
  reach?: number;
}

function dayKey(d: Date): string {
  return d.toISOString().split('T')[0];
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
}

/**
 * Per-day engagement for a workspace over a window.
 *
 * Reads one extra week before `from` so the first day in the window has a
 * baseline to diff against — without it the window's opening day either
 * reports nothing or, worse, books a post's whole lifetime.
 */
export async function buildEngagementSeries(
  workspaceId: string,
  window: { from: Date; to: Date },
  filters: { platform?: string; accountId?: string } = {},
  options: {
    /** Account → first day its platform reports its own daily figure. */
    exactReachFrom?: ReadonlyMap<string, string>;
    /** The same, for engagement. Usually a subset of `exactReachFrom`. */
    exactEngagementFrom?: ReadonlyMap<string, string>;
  } = {}
): Promise<EngagementDay[]> {
  const exactFrom = options.exactReachFrom ?? new Map<string, string>();
  const exactEngagementFrom = options.exactEngagementFrom ?? new Map<string, string>();
  const db = getAdminDb();

  const fromKey = dayKey(window.from);
  const toKey = dayKey(window.to);
  const lookbackFrom = new Date(window.from);
  lookbackFrom.setUTCDate(lookbackFrom.getUTCDate() - BASELINE_LOOKBACK_DAYS);

  let query = db
    .collection('post_metric_snapshots')
    .where('workspaceId', '==', workspaceId)
    .where('date', '>=', dayKey(lookbackFrom))
    .where('date', '<=', toKey)
    .orderBy('date', 'asc');

  // `platform` narrows to a network; `accountId` to one connection and wins,
  // matching the precedence the performance route already documents.
  if (filters.accountId) query = query.where('accountId', '==', filters.accountId);
  else if (filters.platform) query = query.where('platform', '==', filters.platform);

  const snap = await query.get();

  // Group the readings by the series they belong to: one post on one platform.
  const bySeries = new Map<string, SnapshotDoc[]>();
  for (const doc of snap.docs) {
    const data = doc.data() as SnapshotDoc;
    if (!data.postId || !data.platform || !data.date) continue;
    // A row for a platform the post no longer publishes to is real history, but
    // it is frozen — nothing refreshes it — so every delta after the freeze is
    // a structural zero. Excluded from a chart about what is happening now.
    if ((doc.data() as { isBoundPlatform?: boolean }).isBoundPlatform === false) continue;
    const key = `${data.postId}::${data.platform}`;
    const list = bySeries.get(key);
    if (list) list.push(data);
    else bySeries.set(key, [data]);
  }

  interface DayAccumulator {
    engagement: number | null;
    reachByBasis: Map<string, number>;
    spanDays: number;
    posts: Set<string>;
    degraded: boolean;
    estimatedReach: number | null;
    estimatedSpanDays: number;
    estimatedEngagement: number | null;
    estimatedEngagementSpanDays: number;
    estimatedPosts: Set<string>;
    estimatedDegraded: boolean;
  }
  const byDay = new Map<string, DayAccumulator>();

  for (const readings of bySeries.values()) {
    readings.sort((a, b) => (a.date! < b.date! ? -1 : a.date! > b.date! ? 1 : 0));

    // A post's FIRST reading is normally only a baseline — there is no earlier
    // observation to diff it against, so it produces no bar. That silently
    // discarded every post's opening day, which for most posts is its biggest:
    // on prd, a LinkedIn post published 2026-09-01 arrived with 3 comments
    // already on its first reading and the chart plotted 0 for that day, then
    // booked the whole of the next delta to 2026-09-02. Two posts published
    // that day lost 6 engagement between them, and the KPI row — which sums
    // lifetime totals — disagreed with the chart by exactly that.
    //
    // The publish day is the one day the previous reading is known without
    // having taken it: a post has earned nothing at the moment it goes out. So
    // when the first reading IS the publish day (`ageDays === 0`), diff it
    // against zero rather than skipping it.
    //
    // Only `ageDays === 0` qualifies. A series that opens mid-life — a
    // backfill, or a post that first got read a week in — has real engagement
    // before its first reading, and diffing that from zero would book a
    // fortnight of activity onto one day.
    const first = readings[0];
    const startsAtPublish = first?.ageDays === 0;
    const ZERO: SnapshotDoc = { likes: 0, comments: 0, shares: 0, impressions: 0, reach: 0 };

    for (let i = startsAtPublish ? 0 : 1; i < readings.length; i++) {
      const today = readings[i];
      // Index 0 only reaches here when the reading is the post's publish day.
      const yesterday = i === 0 ? { ...ZERO, date: today.date } : readings[i - 1];
      // Only days inside the requested window produce output; the lookback
      // exists solely to give the first one a baseline.
      if (today.date! < fromKey) continue;

      // A field carried forward from a failed read has a delta of 0 by
      // construction. Counting it as "earned nothing" would be a measurement
      // we never took.
      const skipped = new Set([...(today.degradedFields ?? []), ...(today.rebasedFields ?? [])]);
      const delta = (field: 'likes' | 'comments' | 'shares' | 'impressions' | 'reach'): number | null => {
        if (skipped.has(field)) return null;
        const now = today[field];
        const before = yesterday[field];
        if (typeof now !== 'number' || typeof before !== 'number') return null;
        // Cumulative counters; a decrease is a failed read, not lost engagement.
        return Math.max(0, now - before);
      };

      const fields = ['likes', 'comments', 'shares'] as const;
      const parts = fields.map(delta).filter((v): v is number => v !== null);
      // Some component of the sum could not be read, so the total below is of
      // what was measured — not of everything. Only a field the refresh marked
      // as failed counts: a counter the platform does not have at all
      // (Pinterest has no likes, comments or shares; Facebook no shares) is
      // absent from every reading, and flagging it marked every day those
      // platforms were read as partial.
      const partial = fields.some((field) => skipped.has(field));
      const reach = delta('impressions') ?? delta('reach');
      const basis = today.reachBasis || 'impressions';
      const span = Math.max(1, daysBetween(yesterday.date!, today.date!));

      const acc = byDay.get(today.date!) ?? {
        engagement: null,
        reachByBasis: new Map<string, number>(),
        spanDays: 1,
        posts: new Set<string>(),
        degraded: false,
        estimatedReach: null,
        estimatedSpanDays: 0,
        estimatedEngagement: null,
        estimatedEngagementSpanDays: 0,
        estimatedPosts: new Set<string>(),
        estimatedDegraded: false,
      };
      const earned = parts.reduce((sum, v) => sum + v, 0);
      const engagementFrom = today.accountId ? exactEngagementFrom.get(today.accountId) : undefined;
      const engagementEstimated = engagementFrom === undefined || today.date! < engagementFrom;
      if (partial) acc.degraded = true;
      if (parts.length > 0) {
        acc.engagement = (acc.engagement ?? 0) + earned;
      }
      if (engagementEstimated) {
        if (partial) acc.estimatedDegraded = true;
        if (parts.length > 0) {
          acc.estimatedEngagement = (acc.estimatedEngagement ?? 0) + earned;
          acc.estimatedEngagementSpanDays = Math.max(acc.estimatedEngagementSpanDays, span);
        }
        if (earned > 0) acc.estimatedPosts.add(today.postId!);
      }
      if (reach !== null) {
        acc.reachByBasis.set(basis, (acc.reachByBasis.get(basis) ?? 0) + reach);
        const coveredFrom = today.accountId ? exactFrom.get(today.accountId) : undefined;
        if (coveredFrom === undefined || today.date! < coveredFrom) {
          acc.estimatedReach = (acc.estimatedReach ?? 0) + reach;
          acc.estimatedSpanDays = Math.max(acc.estimatedSpanDays, span);
        }
      }
      acc.spanDays = Math.max(acc.spanDays, span);
      // Posts that actually EARNED something, not posts that merely had a
      // reading. On prd, 2026-09-02 read "9 engagement across 8 posts" when two
      // posts produced all nine and the other six were flat — the sentence
      // invited reading 8 as "posts published", which it never was. A post that
      // moved by zero is not part of what arrived that day.
      if (parts.length > 0 && parts.reduce((sum, v) => sum + v, 0) > 0) {
        acc.posts.add(today.postId!);
      }
      byDay.set(today.date!, acc);
    }
  }

  // Emit every day in the window, including the ones nothing was observed on.
  // The gaps are the honest part: they say "not measured", which a zero does not.
  const out: EngagementDay[] = [];
  const cursor = new Date(`${fromKey}T00:00:00Z`);
  const end = new Date(`${toKey}T00:00:00Z`);
  let guard = 0;
  while (cursor <= end && guard < 800) {
    const key = dayKey(cursor);
    const acc = byDay.get(key);
    const bases = acc ? [...acc.reachByBasis.keys()] : [];
    out.push({
      date: key,
      engagement: acc?.engagement ?? null,
      // One basis, one number. More than one and there is no such quantity.
      impressions: bases.length === 1 ? acc!.reachByBasis.get(bases[0])! : null,
      reachBasis: bases.length === 1 ? bases[0] : null,
      spanDays: acc?.spanDays ?? 0,
      posts: acc?.posts.size ?? 0,
      degraded: acc?.degraded ?? false,
      estimatedReach: acc?.estimatedReach ?? null,
      estimatedSpanDays: acc?.estimatedSpanDays ?? 0,
      estimatedEngagement: acc?.estimatedEngagement ?? null,
      estimatedEngagementSpanDays: acc?.estimatedEngagementSpanDays ?? 0,
      estimatedPosts: acc?.estimatedPosts.size ?? 0,
      estimatedDegraded: acc?.estimatedDegraded ?? false,
    });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    guard += 1;
  }
  return out;
}
