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
 *   - socialMetadata API (w_member_social) → reactions + comments
 *   - memberCreatorPostAnalytics API (r_member_postAnalytics) → impressions, reshares
 *
 * For organization accounts:
 *   - socialMetadata API (r_organization_social) → reactions + comments
 *   - organizationalEntityShareStatistics (r_organization_social) → impressions, clicks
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

  // 1. Get reactions + comments via socialMetadata API
  //    Works with w_member_social (personal) or r_organization_social (org)
  let likes = 0;
  let comments = 0;

  try {
    const metadataUrl = `https://api.linkedin.com/rest/socialMetadata/${encodeURIComponent(platformPostId)}`;
    const metadataResponse = await fetch(metadataUrl, { method: 'GET', headers });

    if (!metadataResponse.ok) {
      // Retry with refreshed token on 401
      if (metadataResponse.status === 401 && account.refreshToken) {
        const newToken = await refreshLinkedInToken(account);
        headers['Authorization'] = `Bearer ${newToken}`;
        const retryResponse = await fetch(metadataUrl, { method: 'GET', headers });
        if (retryResponse.ok) {
          const data = parseSocialMetadata(await retryResponse.json());
          likes = data.likes;
          comments = data.comments;
        }
      } else {
        const errorText = await metadataResponse.text();
        console.warn(`LinkedIn socialMetadata error (${metadataResponse.status}): ${errorText}`);
      }
    } else {
      const data = parseSocialMetadata(await metadataResponse.json());
      likes = data.likes;
      comments = data.comments;
    }
  } catch (error) {
    console.warn(`LinkedIn socialMetadata failed for post ${platformPostId}:`, error);
  }

  // 2. Get impressions, reshares via analytics endpoints
  let impressions = 0;
  let shares = 0;
  let clicks = 0;

  if (account.accountType === 'organization') {
    // Org: use organizationalEntityShareStatistics (r_organization_social)
    try {
      const stats = await fetchOrgShareStatistics(account, platformPostId, headers);
      if (stats) {
        impressions = stats.impressions;
        clicks = stats.clicks;
        shares = stats.shares;
      }
    } catch (error) {
      console.warn(`LinkedIn org share statistics not available for post ${platformPostId}:`, error);
    }
  } else {
    // Personal: use memberCreatorPostAnalytics (r_member_postAnalytics)
    try {
      const stats = await fetchMemberPostAnalytics(platformPostId, headers);
      impressions = stats.impressions;
      shares = stats.shares;
    } catch (error) {
      console.warn(`LinkedIn member post analytics not available for post ${platformPostId}:`, error);
    }
  }

  return {
    likes,
    comments,
    shares,
    impressions,
    clicks: clicks || 0,
  };
}

/**
 * Parse socialMetadata response into likes + comments counts.
 */
function parseSocialMetadata(data: {
  reactionSummaries?: Record<string, { count?: number }>;
  commentSummary?: { count?: number; topLevelCount?: number };
}): { likes: number; comments: number } {
  // Sum all reaction types (LIKE, PRAISE, EMPATHY, INTEREST, etc.)
  let likes = 0;
  if (data.reactionSummaries) {
    for (const reaction of Object.values(data.reactionSummaries)) {
      likes += reaction.count ?? 0;
    }
  }

  return {
    likes,
    comments: data.commentSummary?.topLevelCount ?? data.commentSummary?.count ?? 0,
  };
}

/**
 * Fetch post analytics for personal accounts using memberCreatorPostAnalytics.
 * Requires r_member_postAnalytics scope.
 * Makes parallel requests for IMPRESSION and RESHARE metrics.
 */
async function fetchMemberPostAnalytics(
  platformPostId: string,
  headers: Record<string, string>
): Promise<{ impressions: number; shares: number }> {
  // Determine entity parameter format based on URN type
  const entityParam = platformPostId.includes('ugcPost')
    ? `(ugc:${encodeURIComponent(platformPostId)})`
    : `(share:${encodeURIComponent(platformPostId)})`;

  const baseUrl = `https://api.linkedin.com/rest/memberCreatorPostAnalytics?q=entity&entity=${entityParam}&aggregation=TOTAL`;

  const [impressionResponse, reshareResponse] = await Promise.all([
    fetch(`${baseUrl}&queryType=IMPRESSION`, { method: 'GET', headers }),
    fetch(`${baseUrl}&queryType=RESHARE`, { method: 'GET', headers }),
  ]);

  let impressions = 0;
  let shares = 0;

  if (impressionResponse.ok) {
    const data = await impressionResponse.json() as {
      elements?: Array<{ count?: number }>;
    };
    impressions = data.elements?.[0]?.count ?? 0;
  }

  if (reshareResponse.ok) {
    const data = await reshareResponse.json() as {
      elements?: Array<{ count?: number }>;
    };
    shares = data.elements?.[0]?.count ?? 0;
  }

  return { impressions, shares };
}

/**
 * Fetch share statistics for organization accounts.
 * Requires r_organization_social scope.
 */
async function fetchOrgShareStatistics(
  account: SocialAccount,
  platformPostId: string,
  headers: Record<string, string>
): Promise<{ impressions: number; clicks: number; shares: number } | null> {
  const encodedUrn = encodeURIComponent(platformPostId);
  const orgUrn = encodeURIComponent(`urn:li:organization:${account.accountId}`);
  const statsUrl = `https://api.linkedin.com/v2/organizationalEntityShareStatistics?q=organizationalEntity&organizationalEntity=${orgUrn}&shares[0]=${encodedUrn}`;

  const statsResponse = await fetch(statsUrl, { method: 'GET', headers });
  if (!statsResponse.ok) return null;

  const statsData = await statsResponse.json() as {
    elements?: Array<{
      totalShareStatistics?: {
        impressionCount?: number;
        clickCount?: number;
        shareCount?: number;
      };
    }>;
  };

  const stats = statsData.elements?.[0]?.totalShareStatistics;
  if (!stats) return null;

  return {
    impressions: stats.impressionCount ?? 0,
    clicks: stats.clickCount ?? 0,
    shares: stats.shareCount ?? 0,
  };
}
