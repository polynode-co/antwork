import type { SocialAccount } from '@/types/database';
import {
  unreadablePost,
  type CumulativeMetricField,
  type MetricsFetchContext,
  type MetricsFetchResult,
} from '../common/metrics-fetch';
import { youtubeAnalyticsRequestedFor } from '@/lib/socials/youtube-scopes';
import { refreshYouTubeToken, isYouTubeTokenExpired } from './token';
import { fetchYouTubeVideoAnalytics } from './analytics';

/**
 * Fetch engagement metrics for a published YouTube video.
 *
 * Views, likes and comments from the Data API (`videos.list`, statistics).
 * For a channel whose owner was asked for `yt-analytics.readonly` (see
 * `src/lib/socials/youtube-scopes.ts`), watch time, shares and subscribers
 * gained from the Analytics API on top (`./analytics.ts`); for every other
 * channel no Analytics request is made and the result is the Data API alone.
 */
export async function fetchYouTubeMetrics(
  account: SocialAccount,
  platformPostId: string,
  context?: MetricsFetchContext,
): Promise<MetricsFetchResult> {
  const base = await fetchYouTubeDataMetrics(account, platformPostId);
  if (base.unavailableReason === 'not_found') return base;
  if (!youtubeAnalyticsRequestedFor(account.ownerId)) return base;
  return withAnalytics(
    base,
    await fetchYouTubeVideoAnalytics(account, platformPostId, {
      publishedAt: context?.publishedAt,
      now: context?.now,
    }),
  );
}

/**
 * Fold an Analytics read into the Data API result.
 *
 * Measured: the three fields are set, and `watchTimeSeconds` being present is
 * what makes `capabilityVariantFor` answer `youtube:analytics`. No scope: the
 * Data API result unchanged, so the cells read `requires_elevated_scope`.
 * Unreadable: the three fields listed `unavailable`; the monotonic guard
 * carries any earlier reading forward.
 */
export function withAnalytics(
  base: MetricsFetchResult,
  analytics: Awaited<ReturnType<typeof fetchYouTubeVideoAnalytics>>,
): MetricsFetchResult {
  if (analytics.kind === 'requires_scope') return base;
  if (analytics.kind === 'unreadable') {
    return {
      ...base,
      unavailable: [...new Set([...(base.unavailable ?? []), 'watchTimeSeconds', 'shares', 'follows'] as CumulativeMetricField[])],
      unavailableReason: base.unavailableReason ?? analytics.reason,
    };
  }
  return {
    ...base,
    shares: analytics.shares,
    follows: analytics.follows,
    watchTimeSeconds: analytics.watchTimeSeconds,
  };
}

async function fetchYouTubeDataMetrics(
  account: SocialAccount,
  platformPostId: string,
): Promise<MetricsFetchResult> {
  if (isYouTubeTokenExpired(account) && account.refreshToken) {
    try {
      await refreshYouTubeToken(account);
    } catch (error) {
      // error-reporting: log-only — a stale metric is preferable to a failed
      // read; the publish path refreshes properly
      console.warn(`YouTube token refresh failed for metrics fetch:`, error);
    }
  }

  if (!account.accessToken) {
    throw new Error(`No YouTube access token found for account: ${account.accountName}`);
  }

  const url = `https://www.googleapis.com/youtube/v3/videos?part=statistics&id=${platformPostId}`;

  const response = await fetch(url, {
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${account.accessToken}`,
    },
  });

  if (!response.ok) {
    const errorText = await response.text();

    if (response.status === 401 && account.refreshToken) {
      const newToken = await refreshYouTubeToken(account);
      const retryResponse = await fetch(url, {
        method: 'GET',
        headers: { 'Authorization': `Bearer ${newToken}` },
      });
      if (!retryResponse.ok) {
        throw new Error(`YouTube API error (${retryResponse.status}): ${await retryResponse.text()}`);
      }
      return mapYouTubeMetrics(await retryResponse.json());
    }

    throw new Error(`YouTube API error (${response.status}): ${errorText}`);
  }

  return mapYouTubeMetrics(await response.json());
}

function mapYouTubeMetrics(data: {
  items?: Array<{
    statistics?: {
      viewCount?: string;
      likeCount?: string;
      commentCount?: string;
      favoriteCount?: string;
    };
  }>;
}): MetricsFetchResult {
  const stats = data.items?.[0]?.statistics;
  // An empty `items` is a deleted or private video, not one with no views.
  if (!stats) return unreadablePost('not_found');

  // The API omits `likeCount` when the owner hides likes and `commentCount`
  // when comments are off. Absent is "not readable", never 0.
  const unavailable: CumulativeMetricField[] = [];
  if (stats.likeCount == null) unavailable.push('likes');
  if (stats.commentCount == null) unavailable.push('comments');
  if (stats.viewCount == null) unavailable.push('impressions');

  return {
    ...(unavailable.length ? { unavailable, unavailableReason: 'hidden_by_owner' } : {}),
    likes: parseInt(stats.likeCount ?? '0', 10),
    comments: parseInt(stats.commentCount ?? '0', 10),
    // The Data API exposes no share count. This 0 is a placeholder the
    // capability table overrides (unsupported without `youtube:analytics`), and
    // `withAnalytics` replaces it with the real count when there is one.
    shares: 0,
    // viewCount is views, not impressions. Declared so the tile reads "Views"
    // and so this is never summed with LinkedIn's true impressions.
    impressions: parseInt(stats.viewCount ?? '0', 10),
    basis: { impressions: 'views' },
  };
}
