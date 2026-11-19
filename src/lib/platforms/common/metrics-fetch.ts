import type { PostMetrics } from '@/types/database';
import type { ReachBasis } from '@/lib/metrics/metric-model';

/**
 * The cumulative counters a platform can report for a post. Order matters only
 * for stable logging; every consumer treats this as a set.
 */
export const CUMULATIVE_METRIC_FIELDS = [
  'likes',
  'comments',
  'shares',
  'impressions',
  'saves',
  'clicks',
  'reach',
  'bookmarks',
  // Clicks through to the post's destination URL. Not `clicks`, which is any
  // click on the post (expand, media, profile, link) where a platform has it.
  'linkClicks',
  // Visits to the author's profile that came from this post.
  'profileVisits',
  // Followers gained from this post.
  'follows',
  // Total time watched, in seconds, summed over every view. Average watch time
  // is derived from it (see `averageWatchSeconds`), never stored.
  'watchTimeSeconds',
  // X quote posts, read on their own since 2026-11. X's `shares` stays
  // reposts + quotes, as it was stored from the start, so history and the
  // engagement sum keep their meaning; reposts alone are `shares - quotes`.
  'quotes',
] as const;

export type CumulativeMetricField = (typeof CUMULATIVE_METRIC_FIELDS)[number];

/**
 * What a metrics fetcher returns.
 *
 * `unavailable` is the important part: it names the fields this particular read
 * could NOT establish (429, 5xx, an insights endpoint that refused). Those are
 * NOT zeros. A fetcher that reports `impressions: 0` without listing it here is
 * asserting the post genuinely has zero impressions.
 *
 * This distinction exists because writing an unreadable metric as 0 makes a
 * lifetime counter go *down*, which the daily rollup then reads as "yesterday's
 * total was 0" and re-counts the post's entire history as one day of
 * engagement. See `metrics-refresh-service.applyMonotonicGuard`.
 */
export interface MetricsFetchResult extends Omit<PostMetrics, 'comments'> {
  /** Absent when this read could not establish it (a Facebook page post without comment access). */
  comments?: number;
  unavailable?: CumulativeMetricField[];

  /**
   * Why `unavailable` is non-empty, as a short bounded code (`not_found`,
   * `insights_403`). The refresh run tallies it per platform, because a read
   * that stored nothing new is otherwise counted as a plain success, and an
   * insights endpoint refusing every call would show a 0% failure rate on the
   * dashboard. Never an id or a message.
   */
  unavailableReason?: string;

  /**
   * What this particular read's numbers actually count.
   *
   * Only needed where one platform's answer varies per read, because everything
   * else is a static property of the platform and lives in
   * `src/lib/metrics/capabilities.ts`. Two cases vary:
   *
   *   - X returns true impressions when the token carries `non_public_metrics`
   *     and nothing at all otherwise.
   *   - Facebook returns reach for a page post and nothing for a photo object.
   *
   * It also matters when a fetcher CHANGES what it reads — Instagram moving off
   * the deprecated `impressions` onto `views`. The new number is not comparable
   * to the stored one, so `applyMonotonicGuard` must rebase rather than diff;
   * without that the whole lifetime lands on one day as a phantom spike.
   */
  basis?: Partial<Record<CumulativeMetricField, ReachBasis>>;

  /**
   * Fields that do not exist for THIS post's type: watch time on a photo,
   * Instagram profile visits on a reel. Not a failed read (`unavailable`) and
   * not a platform-wide gap (the capability table): the platform has the
   * field, this post cannot have a value for it. Persisted as
   * `inapplicableFields` so the read model shows a dash with the reason
   * instead of "never fetched".
   */
  inapplicable?: CumulativeMetricField[];

  /**
   * The post's permalink as the platform reports it, when this read carried
   * one. The refresh stores it over a different `publishedUrl`, which heals a
   * link that publish could not read (Instagram's permalink fetch failing left
   * a dead `/p/<media id>/` behind).
   */
  permalink?: string;
}

/**
 * What the refresh knows about the post that a fetcher cannot learn from the
 * platform id alone. Optional everywhere: a fetcher must work without it.
 */
export interface MetricsFetchContext {
  /** The post was published with a video. Gates video-only metrics. */
  isVideo?: boolean;
  /** The previous stored read for this platform, when there is one. */
  previous?: {
    metrics?: Partial<Record<CumulativeMetricField, number>>;
    fetchedAt?: Date;
  };
  /** The time of this read. Injected so cadence decisions are testable. */
  now?: Date;
  /** When the post went out. Bounds date-ranged reports (YouTube Analytics). */
  publishedAt?: Date;
}

/**
 * A platform read failed in a way that tells us nothing about the real value.
 * Callers must not substitute a zero.
 */
export class MetricsUnavailableError extends Error {
  constructor(
    public readonly platform: string,
    public readonly status: number,
    detail: string,
  ) {
    super(`${platform} metrics unavailable (${status}): ${detail}`);
    this.name = 'MetricsUnavailableError';
  }
}

/**
 * Longest we are willing to block on a 429 before giving up. The metrics cron
 * runs against a 600s Cloud Run deadline and walks every due post serially, so
 * a long `retry-after` must fail fast rather than eat the whole run.
 */
const MAX_RETRY_AFTER_MS = 20_000;

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Fetch a platform metrics endpoint, honouring `retry-after` on 429 once.
 *
 * The historical-post fetchers (e.g. `platforms/x/fetcher.ts`) have backed off
 * on 429 for a long time; the metrics fetchers never did, which is the most
 * likely trigger of the clustered snapshot regressions seen in production.
 *
 * Throws `MetricsUnavailableError` for any non-OK response so the caller can
 * tell "unreadable" apart from "zero".
 */
export async function fetchMetricsJson<T>(
  url: string,
  init: RequestInit,
  platform: string,
): Promise<T> {
  let res = await fetch(url, init);

  if (res.status === 429) {
    const retryAfterMs = parseInt(res.headers.get('retry-after') || '0', 10) * 1000;
    if (retryAfterMs > 0 && retryAfterMs <= MAX_RETRY_AFTER_MS) {
      await sleep(retryAfterMs);
      res = await fetch(url, init);
    }
  }

  if (!res.ok) {
    // error-reporting: log-only — reading the body is best-effort context for
    // the error we are about to throw; the throw is what carries the failure
    const detail = (await res.text().catch(() => '')).slice(0, 200);
    throw new MetricsUnavailableError(platform, res.status, detail);
  }

  return (await res.json()) as T;
}

/**
 * The answer for a post the platform no longer returns: deleted, made private,
 * or not visible to this token.
 *
 * The fetchers used to read an empty response as all-zero counters, so a
 * deleted post was stored as a real post that nobody saw — four of Iker's
 * LinkedIn posts read 0 on every field for their whole 30 days. Every field
 * unavailable means `applyMonotonicGuard` keeps whatever was last measured and
 * the read model shows "unreadable" instead of a zero.
 */
export function unreadablePost(reason: string): MetricsFetchResult {
  return {
    likes: 0,
    comments: 0,
    shares: 0,
    impressions: 0,
    unavailable: [...CUMULATIVE_METRIC_FIELDS],
    unavailableReason: reason,
  };
}
