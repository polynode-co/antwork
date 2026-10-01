import type { SocialAccount } from '@/types/database';
import { refreshLinkedInToken } from './token';
import { isTokenExpired } from '../common/token-utils';
import {
  MetricsUnavailableError,
  unreadablePost,
  type CumulativeMetricField,
  type MetricsFetchResult,
} from '../common/metrics-fetch';

const LINKEDIN_HEADERS = {
  'X-Restli-Protocol-Version': '2.0.0',
  'LinkedIn-Version': '202601',
};

/**
 * Fetch engagement metrics for a published LinkedIn post.
 *
 * For personal accounts:
 *   - memberCreatorPostAnalytics API (r_member_postAnalytics)
 *     → REACTION, COMMENT, IMPRESSION, RESHARE
 *
 * For organization accounts:
 *   - organizationalEntityShareStatistics (r_organization_social)
 *     → impressions, clicks, shares, likes, comments
 */
export async function fetchLinkedInMetrics(
  account: SocialAccount,
  platformPostId: string
): Promise<MetricsFetchResult> {
  // Refresh token if needed
  if (isTokenExpired(account, 5) && account.refreshToken) {
    try {
      await refreshLinkedInToken(account);
    } catch (error) {
      // error-reporting: log-only — a stale metric is preferable to a failed
      // read; the publish path refreshes properly
      console.warn(`LinkedIn token refresh failed for metrics fetch:`, error);
    }
  }

  if (!account.accessToken) {
    throw new Error(`No LinkedIn access token found for account: ${account.accountName}`);
  }

  const headers: Record<string, string> = {
    'Authorization': `Bearer ${account.accessToken}`,
    ...LINKEDIN_HEADERS,
  };

  if (account.accountType === 'organization') {
    return fetchOrgMetrics(account, platformPostId, headers);
  }

  return fetchMemberMetrics(platformPostId, headers);
}

/**
 * Fetch metrics for personal accounts using memberCreatorPostAnalytics.
 * Requires r_member_postAnalytics scope.
 */
async function fetchMemberMetrics(
  platformPostId: string,
  headers: Record<string, string>
): Promise<MetricsFetchResult> {
  // Determine entity parameter format based on URN type
  const entityParam = platformPostId.includes('ugcPost')
    ? `(ugc:${encodeURIComponent(platformPostId)})`
    : `(share:${encodeURIComponent(platformPostId)})`;

  const baseUrl = `https://api.linkedin.com/rest/memberCreatorPostAnalytics?q=entity&entity=${entityParam}&aggregation=TOTAL`;

  // Fetch all metric types in parallel
  const [reactionRes, commentRes, impressionRes, reshareRes] = await Promise.all([
    fetch(`${baseUrl}&queryType=REACTION`, { method: 'GET', headers }),
    fetch(`${baseUrl}&queryType=COMMENT`, { method: 'GET', headers }),
    fetch(`${baseUrl}&queryType=IMPRESSION`, { method: 'GET', headers }),
    fetch(`${baseUrl}&queryType=RESHARE`, { method: 'GET', headers }),
  ]);

  // A non-OK response tells us nothing about the real count. Returning 0 here
  // would drive lifetime counters *down*: a single rate-limited IMPRESSION
  // query would write "0 impressions" over the post's real count, and the next
  // day's rollup would re-count the whole lifetime as one day. Report the
  // field as unreadable instead and let the caller carry the last known value.
  //
  // An empty `elements` on a 200 is how one query says "none of this" — a post
  // with no reshares yet — so on its own it is a real 0. Empty on ALL FOUR,
  // including impressions, is a post LinkedIn no longer returns.
  let emptyQueries = 0;
  const parseCount = async (res: Response): Promise<number | null> => {
    if (!res.ok) {
      console.warn(`LinkedIn member analytics query failed (${res.status}) for ${platformPostId}`);
      return null;
    }
    const data = await res.json() as { elements?: Array<{ count?: number }> };
    const count = data.elements?.[0]?.count;
    if (typeof count === 'number') return count;
    emptyQueries++;
    return 0;
  };

  const [likes, comments, impressions, shares] = await Promise.all([
    parseCount(reactionRes),
    parseCount(commentRes),
    parseCount(impressionRes),
    parseCount(reshareRes),
  ]);

  if (emptyQueries === 4) return unreadablePost('not_found');

  const unavailable: CumulativeMetricField[] = [];
  if (likes === null) unavailable.push('likes');
  if (comments === null) unavailable.push('comments');
  if (impressions === null) unavailable.push('impressions');
  if (shares === null) unavailable.push('shares');

  // Every sub-query failed — treat the whole read as a failure rather than
  // handing back an all-zero row.
  if (unavailable.length === 4) {
    throw new MetricsUnavailableError('linkedin', reactionRes.status, 'all member analytics queries failed');
  }

  return {
    likes: likes ?? 0,
    comments: comments ?? 0,
    shares: shares ?? 0,
    impressions: impressions ?? 0,
    // A personal profile has no click analytics. This 0 is dropped by the
    // guard via the capability table ('linkedin:personal') and shown as a dash
    // rather than as "nobody clicked".
    clicks: 0,
    // LinkedIn is one of only two sources of TRUE impressions (X with elevated
    // scope is the other). Everything else in the product reports views or
    // reach under the same field name.
    basis: { impressions: 'impressions' },
    ...(unavailable.length ? { unavailable } : {}),
  };
}

/**
 * Fetch metrics for organization accounts using organizationalEntityShareStatistics.
 * Requires r_organization_social scope.
 */
async function fetchOrgMetrics(
  account: SocialAccount,
  platformPostId: string,
  headers: Record<string, string>
): Promise<MetricsFetchResult> {
  const encodedUrn = encodeURIComponent(platformPostId);
  const orgUrn = encodeURIComponent(`urn:li:organization:${account.accountId}`);

  const paramName = platformPostId.includes('ugcPost') ? 'ugcPosts' : 'shares';
  const statsUrl = `https://api.linkedin.com/rest/organizationalEntityShareStatistics?q=organizationalEntity&organizationalEntity=${orgUrn}&${paramName}=List(${encodedUrn})`;

  const statsResponse = await fetch(statsUrl, { method: 'GET', headers });

  if (!statsResponse.ok) {
    const errorText = await statsResponse.text();
    throw new Error(`LinkedIn org stats API error (${statsResponse.status}): ${errorText}`);
  }

  const statsData = await statsResponse.json() as {
    elements?: Array<{
      totalShareStatistics?: {
        impressionCount?: number;
        clickCount?: number;
        shareCount?: number;
        likeCount?: number;
        commentCount?: number;
      };
    }>;
  };

  const stats = statsData.elements?.[0]?.totalShareStatistics;
  // No element: the post was deleted, or belongs to a different organization
  // than this token's. Either way nothing was measured.
  if (!stats) return unreadablePost('not_found');

  return {
    likes: stats?.likeCount ?? 0,
    comments: stats?.commentCount ?? 0,
    shares: stats?.shareCount ?? 0,
    impressions: stats?.impressionCount ?? 0,
    clicks: stats?.clickCount ?? 0,
    basis: { impressions: 'impressions' },
  };
}
