import type { SocialAccount, PostMetrics } from '@/types/database';
import { refreshLinkedInToken } from './token';
import { isTokenExpired } from '../common/token-utils';

/**
 * Fetch engagement metrics for a published LinkedIn post.
 * Uses LinkedIn Marketing API for share statistics.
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

  // LinkedIn share statistics endpoint
  // The platformPostId is the UGC post URN (e.g., "urn:li:ugcPost:123456")
  const encodedUrn = encodeURIComponent(platformPostId);
  const url = `https://api.linkedin.com/v2/socialActions/${encodedUrn}`;

  const headers = {
    'Authorization': `Bearer ${account.accessToken}`,
    'X-Restli-Protocol-Version': '2.0.0',
    'LinkedIn-Version': '202401',
  };

  // Fetch likes count
  const likesResponse = await fetch(`${url}/likes?count=0`, {
    method: 'GET',
    headers,
  });

  // Fetch comments count
  const commentsResponse = await fetch(`${url}/comments?count=0`, {
    method: 'GET',
    headers,
  });

  if (!likesResponse.ok) {
    const errorText = await likesResponse.text();

    // Retry with refreshed token on 401
    if (likesResponse.status === 401 && account.refreshToken) {
      const newToken = await refreshLinkedInToken(account);
      return fetchWithToken(newToken, platformPostId);
    }

    throw new Error(`LinkedIn API error (${likesResponse.status}): ${errorText}`);
  }

  const likesData = await likesResponse.json() as {
    paging?: { total?: number };
  };

  const commentsData = commentsResponse.ok
    ? await commentsResponse.json() as { paging?: { total?: number } }
    : { paging: { total: 0 } };

  // Try to fetch share statistics for impressions/clicks
  let impressions = 0;
  let clicks = 0;

  try {
    // For organization posts, use organizationalEntityShareStatistics
    // For personal posts, use shareStatistics
    const author = account.accountType === 'organization'
      ? `urn:li:organization:${account.accountId}`
      : `urn:li:person:${account.accountId}`;

    const statsUrl = account.accountType === 'organization'
      ? `https://api.linkedin.com/v2/organizationalEntityShareStatistics?q=organizationalEntity&organizationalEntity=${encodeURIComponent(author)}&shares[0]=${encodedUrn}`
      : `https://api.linkedin.com/v2/shareStatistics?q=specific&shares[0]=${encodedUrn}`;

    const statsResponse = await fetch(statsUrl, {
      method: 'GET',
      headers,
    });

    if (statsResponse.ok) {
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
      if (stats) {
        impressions = stats.impressionCount ?? 0;
        clicks = stats.clickCount ?? 0;
      }
    }
  } catch (error) {
    console.warn(`LinkedIn share statistics not available for post ${platformPostId}:`, error);
  }

  return {
    likes: likesData.paging?.total ?? 0,
    comments: commentsData.paging?.total ?? 0,
    shares: 0, // LinkedIn doesn't expose reshare count easily via this endpoint
    impressions,
    clicks: clicks || undefined,
  };
}

async function fetchWithToken(
  accessToken: string,
  platformPostId: string
): Promise<PostMetrics> {
  const encodedUrn = encodeURIComponent(platformPostId);
  const url = `https://api.linkedin.com/v2/socialActions/${encodedUrn}`;

  const headers = {
    'Authorization': `Bearer ${accessToken}`,
    'X-Restli-Protocol-Version': '2.0.0',
    'LinkedIn-Version': '202401',
  };

  const [likesResponse, commentsResponse] = await Promise.all([
    fetch(`${url}/likes?count=0`, { method: 'GET', headers }),
    fetch(`${url}/comments?count=0`, { method: 'GET', headers }),
  ]);

  if (!likesResponse.ok) {
    throw new Error(`LinkedIn API error (${likesResponse.status}): ${await likesResponse.text()}`);
  }

  const likesData = await likesResponse.json() as { paging?: { total?: number } };
  const commentsData = commentsResponse.ok
    ? await commentsResponse.json() as { paging?: { total?: number } }
    : { paging: { total: 0 } };

  return {
    likes: likesData.paging?.total ?? 0,
    comments: commentsData.paging?.total ?? 0,
    shares: 0,
    impressions: 0,
  };
}
