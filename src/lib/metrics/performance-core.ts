/**
 * The browser-safe half of `performance.ts`: the rows, summaries and account
 * list built from posts and accounts already in hand, with no Firestore read.
 *
 * Split out so the workspace Home can build the same rows from the posts it
 * already holds and draw "Do more of this" from the analytics page's own
 * findings: one engine for both pages, and no extra read on every Home open.
 * `performance.ts` does the server's reads and calls `assemblePerformance`.
 */
import type { CumulativeMetricField } from '@/lib/platforms/common/metrics-fetch';
import type { PlatformMetrics, ScheduledPost, SocialAccount } from '@/types/database';
import { buildMetricCells } from './build-cells';
import { capabilityVariantFor, reachBasisFor } from './capabilities';
import {
  averageWatchSeconds,
  ENGAGEMENT_FIELDS,
  isSummable,
  sumCells,
  supportsRate,
  type MetricCell,
  type ReachBasis,
} from './metric-model';
import { expandPostPlatforms, UNATTRIBUTED } from './resolve-platform';
import { derivePostFormat, firstImageUrl, firstVideoUrl, type PostFormat } from './post-format';
import { manualRefreshAllowed, manualRefreshAvailableAt } from './refresh-cadence';


export interface PerformanceRow {
  postId: string;
  platform: string;
  text: string;
  publishedAt: string | null;
  accountId?: string;
  campaignId?: string;
  /** The post's goal (e.g. "Educate"), when it has one. */
  goal?: string;
  /** The post's link on the platform, when the publish recorded one. */
  url?: string;
  metrics: Record<CumulativeMetricField, MetricCell>;
  /** likes + comments + shares, null when none of the three was measured. */
  engagement: number | null;
  /** Only where the denominator supports one. See `supportsRate`. */
  rate: number | null;
  /**
   * Seconds watched per view, derived from `watchTimeSeconds` over a `views`
   * denominator. Null everywhere else; see `averageWatchSeconds`.
   */
  avgWatchTimeSeconds?: number | null;
  degraded: CumulativeMetricField[];
  /** Read off the post's media list; see `derivePostFormat`. */
  format?: PostFormat;
  /** The first media item, when it is an image, for a thumbnail. */
  imageUrl?: string;
  /** The first media item, when it is a video: no thumbnail is stored, so the card draws a frame. */
  videoUrl?: string;
}

export interface PlatformSummary {
  platform: string;
  postCount: number;
  reachBasis?: ReachBasis;
  /** Totals over `measured` cells only. `null` where nothing was measurable. */
  totals: Partial<Record<CumulativeMetricField, number | null>>;
  engagement: number | null;
  rate: number | null;
  /**
   * Counters we expected to have and don't — a failed read carried forward, or
   * a post never successfully measured.
   *
   * Deliberately NOT the count of cells missing from the totals. Half of those
   * are `unsupported`: Pinterest has no likes endpoint and never will, and
   * counting that as something "not measured" fills a LinkedIn card's
   * "counters not measured" line with fields nobody could ever have supplied. A number the reader cannot act on
   * reads as a fault report, so only the actionable gaps are counted here.
   */
  skipped: number;
  /**
   * Newest `fetchedAt` contributing: when this platform's numbers were last
   * actually read. This is what "Synced" means to a reader.
   */
  syncedAt: string | null;
  /**
   * Oldest `fetchedAt` contributing — the staleness signal, reported alongside
   * rather than instead of `syncedAt`.
   *
   * These used to be one field holding the oldest stamp, shown under a "Synced"
   * label. That label claims a last-refresh time, and the oldest stamp is not
   * one: the refresh cron only queries posts published within its `maxAgeDays`
   * window, so a post's `fetchedAt` freezes for good once it ages out. Any
   * range wider than that window therefore contains frozen posts, and the badge
   * was pinned to the oldest of them and never moved. On prd's default 90-day
   * range it read three months stale while the cron was refreshing on schedule
   * every six hours.
   */
  oldestAsOf: string | null;
}

/**
 * A connected account, as the filter needs it.
 *
 * Not restricted to accounts with posts in the window: a CONNECTED account that
 * published nothing this period is exactly the case a reader wants to select
 * and see stated, and dropping it turns "you posted nothing" into "this account
 * does not exist".
 *
 * The one combination that is dropped is disconnected AND silent in the window.
 * A disconnected account whose posts are still in view has to stay, or its
 * numbers are in the totals with no way to isolate them; one with nothing in
 * view is a dead row that only makes the list longer.
 *
 * Tokens and ids are not on this shape and must not be added — it crosses to
 * the browser.
 */
export interface PerformanceAccount {
  id: string;
  platform: string;
  name: string;
  handle: string;
  imageUrl?: string;
  /** A disconnected account keeps its history, and the filter says so. */
  isActive: boolean;
  /** Posts by this account inside the window. */
  postCount: number;
  /** LinkedIn and Facebook split on it: a page reports differently from a profile. */
  accountType?: string;
  /**
   * The token health cron gave up on this account's token. Its numbers stop
   * moving until it is reconnected, which is the one thing the reader can do.
   */
  needsReconnect?: boolean;
  /** When the account was connected, ISO. "Collecting since" for a new one. */
  connectedAt?: string | null;
  /**
   * The Refresh button's state for this account (`refresh-cadence.ts`):
   * `allowed` is false on X, which is never refreshed by hand; `availableAt`
   * is when its rest ends (ISO), null when it can be refreshed now.
   */
  refresh?: { allowed: boolean; availableAt: string | null };
}

export interface WorkspacePerformance {
  window: { from: string; to: string };
  /** Everything the filter can offer. */
  accounts: PerformanceAccount[];
  platforms: PlatformSummary[];
  rows: PerformanceRow[];
  rowCount: number;
  /** How many rows carry at least one carried-forward counter. */
  degradedRows: number;
  /**
   * The same summaries over the preceding window of equal length, present only
   * when `compare` was asked for. Platforms with no posts in that window are
   * absent rather than zeroed — nothing published is not a score of nothing.
   */
  previous?: PlatformSummary[];
}

export interface PerformanceQuery {
  from: Date;
  to: Date;
  platform?: string;
  /** One connected account. Narrower than `platform`, and wins over it. */
  accountId?: string;
  limit?: number;
  /**
   * Also summarise the equally-long window immediately before `from`, so a card
   * can say "+34% vs the previous 30 days".
   *
   * Done in one Firestore read over the doubled range rather than a second
   * round trip, because the two cohorts have to be built by the same code from
   * the same capability table or the delta compares two different definitions.
   */
  compare?: boolean;
}

/** The platform link the publish stored for this post, if any. Read off the doc already loaded. */
function publishedUrlOf(post: ScheduledPost, platform: string): string | undefined {
  const status = (post.platformStatus as Record<string, unknown> | undefined)?.[platform];
  if (!status || typeof status !== 'object') return undefined;
  const url = (status as { status?: unknown; publishedUrl?: unknown }).publishedUrl;
  return (status as { status?: unknown }).status === 'success' && typeof url === 'string' && url ? url : undefined;
}

/**
 * Rows, summaries and the account list for posts already read: published,
 * inside the queried window (and the one before it under `compare`).
 */
export function assemblePerformance(
  posts: ScheduledPost[],
  accounts: SocialAccount[],
  query: Pick<PerformanceQuery, 'from' | 'to' | 'platform' | 'accountId' | 'compare'>,
): WorkspacePerformance {
  const rows: PerformanceRow[] = [];

  for (const post of posts) {
    // Soft-deleted posts keep their metrics_history for the rollup but must not
    // appear in a report.
    if (post.deletedAt) continue;

    for (const platform of expandPostPlatforms(post, accounts)) {
      const stored = post.platformMetrics?.[platform as keyof NonNullable<ScheduledPost['platformMetrics']>] as
        | PlatformMetrics
        | undefined;

      const account = accounts.find((a) => a.id === post.accountId);
      const variant =
        platform === UNATTRIBUTED
          ? undefined
          : capabilityVariantFor(platform, account, {
              impressions: stored?.metrics?.impressions,
              reach: stored?.metrics?.reach,
              watchTimeSeconds: stored?.metrics?.watchTimeSeconds,
              comments: stored?.metrics?.comments,
              basis: stored?.basis,
              degradedFields: stored?.degradedFields,
            });

      const metrics = buildMetricCells(platform, stored, variant);
      const engagement = sumCells(ENGAGEMENT_FIELDS.map((f) => metrics[f])).total;
      const reach = metrics.impressions;
      const status = (post.platformStatus as Record<string, unknown> | undefined)?.[platform];

      rows.push({
        postId: post.id,
        platform,
        text: post.content?.text ?? '',
        publishedAt: toIso(post.publishedAt),
        accountId: post.accountId,
        campaignId: post.campaignId,
        goal: typeof post.goal === 'string' && post.goal ? post.goal : undefined,
        url: publishedUrlOf(post, platform),
        metrics,
        engagement,
        rate: rateFor(engagement, reach),
        avgWatchTimeSeconds: averageWatchSeconds(metrics.watchTimeSeconds, reach),
        degraded: stored?.degradedFields ?? [],
        format: platform === UNATTRIBUTED ? undefined : derivePostFormat(platform, post.content?.mediaUrls, status),
        imageUrl: firstImageUrl(post.content?.mediaUrls, status),
        videoUrl: firstVideoUrl(post.content?.mediaUrls),
      });
    }
  }

  // Account is the narrower filter, so it wins. Both are applied server-side
  // rather than in the browser because `previous` arrives already aggregated —
  // a client-side filter could not narrow the cohort it is compared against.
  const filtered = query.accountId
    ? rows.filter((r) => r.accountId === query.accountId)
    : query.platform
      ? rows.filter((r) => r.platform === query.platform)
      : rows;

  // `publishedAt` is null only for a post whose timestamp never got written.
  // It cannot be placed in either cohort, so it stays in the current one, where
  // the table can at least show it, and is excluded from the comparison.
  const fromMs = query.from.getTime();
  const inWindow = (r: PerformanceRow) => !r.publishedAt || Date.parse(r.publishedAt) >= fromMs;

  const current = query.compare ? filtered.filter(inWindow) : filtered;
  const previous = query.compare ? filtered.filter((r) => !inWindow(r)) : [];

  return {
    window: { from: query.from.toISOString(), to: query.to.toISOString() },
    accounts: describeAccounts(accounts, current),
    platforms: summarise(current),
    rows: current,
    rowCount: current.length,
    degradedRows: current.filter((r) => r.degraded.length > 0).length,
    ...(query.compare ? { previous: summarise(previous) } : {}),
  };
}

/**
 * The account list the filter renders, with how many posts each has in view.
 *
 * The count is taken from the CURRENT cohort only. Including the comparison
 * window would make the filter promise posts that the page will not then show.
 */
function describeAccounts(
  accounts: Array<{ id: string } & Partial<SocialAccount>>,
  rows: PerformanceRow[],
): PerformanceAccount[] {
  const now = Date.now();
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (row.accountId) counts.set(row.accountId, (counts.get(row.accountId) ?? 0) + 1);
  }

  return accounts
    .map((a) => ({
      id: a.id,
      platform: a.platform ?? '',
      name: a.accountName ?? a.accountHandle ?? a.id,
      handle: a.accountHandle ?? '',
      imageUrl: a.profileImageUrl,
      isActive: a.isActive !== false,
      postCount: counts.get(a.id) ?? 0,
      accountType: a.accountType,
      needsReconnect:
        a.tokenHealthStatus === 'expired' ||
        a.tokenHealthStatus === 'needs_reconnection',
      connectedAt: toIso(a.connectedAt),
      refresh: refreshState(a.platform, a.metricsRefreshRequestedAt, now),
    }))
    .filter((a) => a.platform && (a.postCount > 0 || a.isActive))
    .sort(
      (a, b) =>
        a.platform.localeCompare(b.platform) || b.postCount - a.postCount || a.name.localeCompare(b.name),
    );
}

/** The start of the equally-long window immediately before `from`. */
export function previousWindowStart(from: Date, to: Date): Date {
  return new Date(from.getTime() - (to.getTime() - from.getTime()));
}

/**
 * Per-platform summaries. Deliberately no workspace-wide total.
 *
 * Summing a LinkedIn impression, a TikTok view and a Facebook reach produces a
 * number with no unit, and it was the denominator of the headline engagement
 * rate. There is no cross-platform figure on the page any more except the post
 * count, which is the one thing that genuinely adds up.
 */
/**
 * Roll rows up per platform. Exported for tests: it is pure, and the staleness
 * arithmetic it does is the part that was wrong.
 */
export function summarise(rows: PerformanceRow[]): PlatformSummary[] {
  const byPlatform = new Map<string, PerformanceRow[]>();
  for (const row of rows) {
    const list = byPlatform.get(row.platform) ?? [];
    list.push(row);
    byPlatform.set(row.platform, list);
  }

  const summaries: PlatformSummary[] = [];

  for (const [platform, platformRows] of byPlatform) {
    const totals: PlatformSummary['totals'] = {};

    for (const field of Object.keys(platformRows[0].metrics) as CumulativeMetricField[]) {
      totals[field] = sumCells(platformRows.map((r) => r.metrics[field])).total;
    }

    // Only the gaps that could close. `sumCells` reports every cell it left
    // out, `unsupported` ones included, and those are permanent properties of
    // the platform's API rather than a measurement we are still missing.
    //
    // A `never_fetched` cell counts only on a row that was never read at all.
    // On a row that WAS read, it is a field the post predates (link clicks on
    // a post published before they were collected) or a counter read on a
    // slower cadence, and nothing the reader can do will fill it.
    const skipped = platformRows
      .flatMap((r) => {
        const cells = Object.values(r.metrics);
        const neverRead = cells.every((c) => c.state === 'never_fetched' || c.state === 'unsupported');
        return cells.filter(
          (c) =>
            c.state === 'unreadable' ||
            c.state === 'awaiting_permission' ||
            (c.state === 'never_fetched' && neverRead),
        );
      }).length;

    const engagement = sumCells(
      platformRows.flatMap((r) => ENGAGEMENT_FIELDS.map((f) => r.metrics[f])),
    ).total;

    // Every cell, not just `impressions`. All of a post's cells carry the same
    // `fetchedAt` (`buildMetricCells` reads it once), so widening this changes
    // nothing where impressions is supported — but where it is NOT, the
    // impressions cell is `unsupported` and carries no stamp at all. Keying on
    // it alone made Facebook and `x:basic` invisible here, so a platform that
    // reports no impressions contributed no staleness and no sync time either.
    const asOfValues = platformRows
      .flatMap((r) => Object.values(r.metrics))
      .map((c) => c.asOf)
      .filter((v): v is string => Boolean(v))
      .sort();

    const basis = platform === UNATTRIBUTED ? undefined : reachBasisFor(platform);

    summaries.push({
      platform,
      postCount: new Set(platformRows.map((r) => r.postId)).size,
      reachBasis: basis,
      totals,
      engagement,
      rate: supportsRate(basis) ? ratio(engagement, totals.impressions ?? null) : null,
      skipped,
      syncedAt: asOfValues[asOfValues.length - 1] ?? null,
      oldestAsOf: asOfValues[0] ?? null,
    });
  }

  // Biggest first, but `unattributed` always last — it is a residue, not a
  // platform, and it should never head the list.
  return summaries.sort((a, b) => {
    if (a.platform === UNATTRIBUTED) return 1;
    if (b.platform === UNATTRIBUTED) return -1;
    return b.postCount - a.postCount;
  });
}

/** A rate only where the denominator was measured AND means something. */
function rateFor(engagement: number | null, reach: MetricCell): number | null {
  if (!isSummable(reach) || !supportsRate(reach.basis)) return null;
  return ratio(engagement, reach.value);
}

function ratio(numerator: number | null, denominator: number | null): number | null {
  if (numerator == null || denominator == null || denominator === 0) return null;
  return Math.round((numerator / denominator) * 1000) / 10;
}

/** The Refresh button's state for one account: see `PerformanceAccount.refresh`. */
function refreshState(platform: string | undefined, lastRequested: unknown, now: number) {
  const last = toIso(lastRequested);
  const at = manualRefreshAvailableAt(platform, last ? Date.parse(last) : null, now);
  return { allowed: manualRefreshAllowed(platform), availableAt: at ? new Date(at).toISOString() : null };
}

function toIso(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && value !== null && 'toDate' in value) {
    const d = (value as { toDate: () => Date }).toDate();
    return d instanceof Date ? d.toISOString() : null;
  }
  return null;
}

/**
 * The reporting window, from explicit dates or from a day count. Shared by the
 * analytics page's route and `GET /api/v1/analytics/performance`.
 *
 * `from` is pinned to the start of its UTC day and `to` to the end of its own,
 * so a single-day range covers that whole day rather than the instant the
 * request happened to arrive. Inclusive of today, unlike the rollup route this
 * replaced — there is no cron in the path, so a post published an hour ago is
 * already reportable.
 *
 * Bounded at two years. The window sizes the Firestore read and, under
 * `compare`, doubles it; an unbounded `days` is a way for one request to walk
 * the whole corpus.
 */
export const MAX_WINDOW_DAYS = 730;

export function parsePerformanceRange(params: URLSearchParams): { from: Date; to: Date } | null {
  const rawFrom = params.get('from');
  const rawTo = params.get('to');

  if (rawFrom || rawTo) {
    const from = new Date(`${rawFrom}T00:00:00.000Z`);
    const to = new Date(`${rawTo}T23:59:59.999Z`);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) return null;
    const span = (to.getTime() - from.getTime()) / 864e5;
    if (span > MAX_WINDOW_DAYS) return null;
    return { from, to };
  }

  const days = Math.min(Math.max(parseInt(params.get('days') || '30', 10) || 30, 1), MAX_WINDOW_DAYS);
  const to = new Date();
  const from = new Date(to);
  from.setUTCDate(from.getUTCDate() - (days - 1));
  from.setUTCHours(0, 0, 0, 0);
  return { from, to };
}
