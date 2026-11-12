import type { SocialAccount } from '@/types/database';
import { unreadablePost, type CumulativeMetricField, type MetricsFetchResult } from '../common/metrics-fetch';

const FB_API_VERSION = 'v21.0';

/**
 * Fetch engagement metrics for a published Facebook post.
 *
 * Two post types are handled:
 * 1. Page posts (pageId_postId format) — use insights endpoint
 *    Working metrics: post_total_media_view_unique, post_clicks, post_reactions_by_type_total;
 *    shares, views and the comment count from a second fields call
 * 2. Photo/video objects (plain ID) — use likes.summary + comments.summary fields
 */
export async function fetchFacebookMetrics(
  account: SocialAccount,
  platformPostId: string
): Promise<MetricsFetchResult> {
  if (!account.accessToken) {
    throw new Error(`No Facebook access token found for account: ${account.accountName}`);
  }

  const isPagePost = platformPostId.includes('_');

  if (isPagePost) {
    return fetchPagePostMetrics(account, platformPostId);
  } else {
    return fetchPhotoMetrics(account, platformPostId);
  }
}

/**
 * Fetch metrics for page posts (pageId_postId format) via insights endpoint.
 * The engagement fields (reactions, comments, shares) require Advanced Access
 * for pages_read_engagement, so we use insights instead which work with read_insights.
 */
async function fetchPagePostMetrics(
  account: SocialAccount,
  platformPostId: string
): Promise<MetricsFetchResult> {
  // Null until the insights response names it. These used to start at 0 and a
  // failed insights call returned them unchanged, so a 403 was stored as a
  // post with no reach, no clicks and no reactions — and counted as a success.
  let likes: number | null = null;
  let reach: number | null = null;
  let clicks: number | null = null;
  let clicksByType: Record<string, number> | null = null;
  let failure: string | undefined;

  try {
    // `post_total_media_view_unique` (unique viewers) replaces the retired
    // `post_impressions_unique`. Meta now answers that name with "(#100) The
    // value must be a valid insights metric", and one invalid name fails the
    // WHOLE call, reactions and clicks included.
    //
    // `post_clicks_by_type` is listed, lifetime and not deprecated, in Meta's
    // Page Post Engagement metrics; it rides in the same call.
    // https://developers.facebook.com/docs/graph-api/reference/insights
    const metrics = 'post_total_media_view_unique,post_clicks,post_clicks_by_type,post_reactions_by_type_total';
    const insightsUrl = `https://graph.facebook.com/${FB_API_VERSION}/${platformPostId}/insights?metric=${metrics}&access_token=${account.accessToken}`;
    const response = await fetch(insightsUrl);

    if (response.ok) {
      const data = await response.json() as {
        data?: Array<{
          name: string;
          period?: string;
          values: Array<{ value: number | Record<string, number> }>;
        }>;
      };

      for (const metric of data.data || []) {
        const value = metric.values?.[0]?.value;
        if (value == null) continue;

        switch (metric.name) {
          case 'post_total_media_view_unique':
            // Returned twice, once per period. Only `lifetime` is the post's
            // cumulative reach; the `day` rows are per-day buckets.
            if (metric.period === 'lifetime' && typeof value === 'number') reach = value;
            break;
          case 'post_clicks':
            if (typeof value === 'number') clicks = value;
            break;
          case 'post_clicks_by_type':
            if (typeof value === 'object') clicksByType = value;
            break;
          case 'post_reactions_by_type_total':
            if (typeof value === 'object') {
              likes = Object.values(value).reduce((sum, v) => sum + (v || 0), 0);
            }
            break;
        }
      }
    } else {
      failure = `insights_${response.status}`;
      console.warn(`[FB Metrics] Insights failed for ${platformPostId} (${response.status}):`, await response.text());
    }
  } catch {
    // error-reporting: log-only — recorded as `unavailableReason` below, which
    // the refresh run tallies per platform
    failure = 'insights_error';
  }

  if (likes === null && reach === null && clicks === null) {
    return unreadablePost(failure ?? 'empty_insights');
  }

  const extended = await fetchPagePostViewsAndShares(account, platformPostId);
  const unavailable: CumulativeMetricField[] = [];
  if (likes === null) unavailable.push('likes');
  if (reach === null) unavailable.push('reach');
  if (clicks === null) unavailable.push('clicks');
  // The views call answered without a number: tried and not read, unlike a
  // call that did not answer, which leaves views unsupported for this read.
  if (extended && extended.views === null) unavailable.push('impressions');
  // Left absent, not listed unavailable, when it cannot be established: an
  // incomplete breakdown is not a failed read, and listing it would put every
  // such page post in the refresh's unreadable tally on every tick.
  const linkClicks = linkClicksFrom(clicksByType, clicks);

  return {
    likes: likes ?? 0,
    // The top-level comment count rides on the second call, as on a photo.
    // Absent when that call could not read it, which keeps the post on
    // `facebook:page_post_extended` (comments unsupported) instead of a 0.
    ...(typeof extended?.comments === 'number' ? { comments: extended.comments } : {}),
    // Shares and views come from the second call. When it did not answer they
    // stay unsupported (`facebook:page_post`), dropped by the guard, a dash.
    shares: extended?.shares ?? 0,
    // `post_total_media_view_unique` is REACH — distinct people, not renders — and
    // is reported once, as `reach`. Views (`post_media_view`, every time the
    // post was on screen) are the impressions headline, declared only when read.
    impressions: extended?.views ?? 0,
    reach: reach ?? 0,
    clicks: clicks ?? 0,
    ...(linkClicks !== null ? { linkClicks } : {}),
    basis: extended ? { reach: 'reach', impressions: 'views' } : { reach: 'reach' },
    ...(unavailable.length ? { unavailable, unavailableReason: 'partial_insights' } : {}),
  };
}

/**
 * A page post's share count, comment count and lifetime views, from one call
 * of its own.
 *
 * Kept out of the insights call on purpose: one metric name Meta does not
 * know fails that WHOLE call (as `post_impressions_unique` does), and
 * likes, reach and clicks must not ride on a newer metric. `post_media_view`
 * is the `post_impressions` replacement in Meta's views migration. Null when
 * the call did not answer, which leaves both unsupported for this read
 * (`capabilityVariantFor`). Meta omits `shares` on a post nobody shared, so
 * an answered call without it is a measured 0.
 *
 * `comments.limit(0).summary(true)` is the photo path's comment count on the
 * same request (no comment bodies, only `summary.total_count`). One field the
 * token may not read fails the whole call, as `post_impressions_unique` did,
 * so a refused call is asked once more without it: views and shares never
 * ride on the comment count. `comments` is null whenever it was not read.
 */
const VIEWS_FIELDS = 'shares,insights.metric(post_media_view){name,period,values}';
const COMMENTS_FIELD = 'comments.limit(0).summary(true)';

async function fetchPagePostViewsAndShares(
  account: SocialAccount,
  platformPostId: string,
): Promise<{ shares: number; views: number | null; comments: number | null } | null> {
  const read = (fields: string) =>
    fetch(
      `https://graph.facebook.com/${FB_API_VERSION}/${platformPostId}?fields=${encodeURIComponent(fields)}&access_token=${account.accessToken}`,
    );
  try {
    let response = await read(`${VIEWS_FIELDS},${COMMENTS_FIELD}`);
    if (!response?.ok) response = await read(VIEWS_FIELDS);
    if (!response?.ok) {
      // error-reporting: log-only — best-effort: the post keeps its insights numbers.
      console.warn(`[FB Metrics] Views/shares failed for ${platformPostId} (${response?.status})`);
      return null;
    }
    const data = (await response.json()) as {
      shares?: { count?: number };
      comments?: { summary?: { total_count?: number } };
      insights?: { data?: Array<{ name: string; period?: string; values?: Array<{ value: unknown }> }> };
    };
    const rows = data.insights?.data ?? [];
    const lifetime = rows.find((m) => m.name === 'post_media_view' && m.period === 'lifetime') ?? rows.find((m) => m.name === 'post_media_view');
    const value = lifetime?.values?.[0]?.value;
    const comments = data.comments?.summary?.total_count;
    return {
      shares: typeof data.shares?.count === 'number' ? data.shares.count : 0,
      views: typeof value === 'number' ? value : null,
      comments: typeof comments === 'number' ? comments : null,
    };
  } catch {
    // error-reporting: log-only — best-effort, as above.
    return null;
  }
}

/**
 * The "link clicks" share of `post_clicks_by_type`, or null when it cannot be
 * established.
 *
 * Meta's reference lists the metric but not its keys. Like the other
 * `*_by_type` breakdowns it omits a type with no clicks, so a missing key is
 * a 0 only when the breakdown is provably complete: its parts add up to
 * `post_clicks`. Otherwise the key may simply be named differently, and the
 * honest answer is "unknown", not 0.
 */
export function linkClicksFrom(
  byType: Record<string, number> | null,
  totalClicks: number | null,
): number | null {
  if (!byType) return null;
  const value = byType['link clicks'];
  if (typeof value === 'number') return value;
  const sum = Object.values(byType).reduce((acc, v) => acc + (typeof v === 'number' ? v : 0), 0);
  return totalClicks !== null && sum === totalClicks ? 0 : null;
}

/**
 * Fetch metrics for photo/video objects (plain ID format).
 * These support likes.summary and comments.summary directly
 * but don't have insights or reactions/shares fields.
 */
async function fetchPhotoMetrics(
  account: SocialAccount,
  platformPostId: string
): Promise<MetricsFetchResult> {
  let likes: number | null = null;
  let comments: number | null = null;
  let failure: string | undefined;

  try {
    const fieldsUrl = `https://graph.facebook.com/${FB_API_VERSION}/${platformPostId}?fields=likes.summary(true),comments.summary(true)&access_token=${account.accessToken}`;
    const response = await fetch(fieldsUrl);

    if (response.ok) {
      const data = await response.json() as {
        likes?: { summary?: { total_count?: number } };
        comments?: { summary?: { total_count?: number } };
      };
      likes = data.likes?.summary?.total_count ?? null;
      comments = data.comments?.summary?.total_count ?? null;
    } else {
      failure = `fields_${response.status}`;
      console.warn(`[FB Metrics] Photo fields failed for ${platformPostId} (${response.status}):`, await response.text());
    }
  } catch {
    // error-reporting: log-only — recorded as `unavailableReason` below, which
    // the refresh run tallies per platform
    failure = 'fields_error';
  }

  if (likes === null && comments === null) {
    return unreadablePost(failure ?? 'not_found');
  }

  const unavailable: CumulativeMetricField[] = [];
  if (likes === null) unavailable.push('likes');
  if (comments === null) unavailable.push('comments');

  return {
    ...(unavailable.length ? { unavailable, unavailableReason: 'partial_fields' } : {}),
    likes: likes ?? 0,
    comments: comments ?? 0,
    // A plain photo/video object has no insights endpoint at all, so neither
    // of these was ever read. Both are unsupported for this object kind rather
    // than genuinely zero.
    shares: 0,
    impressions: 0,
  };
}
