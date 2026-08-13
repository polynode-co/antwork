import type { SocialAccount, PostMetrics } from '@/types/database';
import { refreshLinkedInToken } from './token';
import { isTokenExpired } from '../common/token-utils';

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
): Promise<PostMetrics> {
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
): Promise<PostMetrics> {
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

  const parseCount = async (res: Response): Promise<number> => {
    if (!res.ok) return 0;
    const data = await res.json() as { elements?: Array<{ count?: number }> };
    return data.elements?.[0]?.count ?? 0;
  };

  const [likes, comments, impressions, shares] = await Promise.all([
    parseCount(reactionRes),
    parseCount(commentRes),
    parseCount(impressionRes),
    parseCount(reshareRes),
  ]);

  return {
    likes,
    comments,
    shares,
    impressions,
    clicks: 0,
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
): Promise<PostMetrics> {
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

  return {
    likes: stats?.likeCount ?? 0,
    comments: stats?.commentCount ?? 0,
    shares: stats?.shareCount ?? 0,
    impressions: stats?.impressionCount ?? 0,
    clicks: stats?.clickCount ?? 0,
  };
}
