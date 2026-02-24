import type { SocialAccount, PostMetrics } from '@/types/database';
import { refreshLinkedInToken } from './token';
import { isTokenExpired } from '../common/token-utils';

/**
 * Fetch engagement metrics for a published LinkedIn post.
 * Uses the LinkedIn Posts API (/rest/posts) for engagement counts
 * and share statistics endpoints for impressions/clicks.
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

  const headers = {
    'Authorization': `Bearer ${account.accessToken}`,
    'X-Restli-Protocol-Version': '2.0.0',
    'LinkedIn-Version': '202401',
  };

  // Use the Posts API to get engagement counts (likes, comments, reposts)
  // This works with w_member_social / r_organization_social scopes
  const encodedUrn = encodeURIComponent(platformPostId);
  const postUrl = `https://api.linkedin.com/rest/posts/${encodedUrn}`;

  const postResponse = await fetch(postUrl, {
    method: 'GET',
    headers,
  });

  if (!postResponse.ok) {
    // Retry with refreshed token on 401
    if (postResponse.status === 401 && account.refreshToken) {
      const newToken = await refreshLinkedInToken(account);
      return fetchWithToken(newToken, platformPostId, account);
    }

    const errorText = await postResponse.text();
    throw new Error(`LinkedIn API error (${postResponse.status}): ${errorText}`);
  }

  const postData = await postResponse.json() as {
    likeCount?: number;
    commentCount?: number;
    repostCount?: number;
    impressionCount?: number;
    clickCount?: number;
  };

  let likes = postData.likeCount ?? 0;
  let comments = postData.commentCount ?? 0;
  let shares = postData.repostCount ?? 0;
  let impressions = postData.impressionCount ?? 0;
  let clicks = postData.clickCount ?? 0;

  // If impressions not available from post endpoint, try share statistics
  if (impressions === 0) {
    try {
      const stats = await fetchShareStatistics(account, platformPostId, headers);
      if (stats) {
        impressions = stats.impressions;
        clicks = stats.clicks || clicks;
        // Also use stats engagement counts as fallback if post endpoint returned 0
        if (likes === 0 && stats.likes) likes = stats.likes;
        if (comments === 0 && stats.comments) comments = stats.comments;
        if (shares === 0 && stats.shares) shares = stats.shares;
      }
    } catch (error) {
      console.warn(`LinkedIn share statistics not available for post ${platformPostId}:`, error);
    }
  }

  return {
    likes,
    comments,
    shares,
    impressions,
    clicks: clicks || undefined,
  };
}

/**
 * Fetch share statistics for impressions/clicks.
 * Uses organizationalEntityShareStatistics for org accounts
 * and shareStatistics for personal accounts.
 */
async function fetchShareStatistics(
  account: SocialAccount,
  platformPostId: string,
  headers: Record<string, string>
): Promise<{ impressions: number; clicks: number; likes?: number; comments?: number; shares?: number } | null> {
  const encodedUrn = encodeURIComponent(platformPostId);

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

  if (!statsResponse.ok) return null;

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
  if (!stats) return null;

  return {
    impressions: stats.impressionCount ?? 0,
    clicks: stats.clickCount ?? 0,
    likes: stats.likeCount,
    comments: stats.commentCount,
    shares: stats.shareCount,
  };
}

async function fetchWithToken(
  accessToken: string,
  platformPostId: string,
  account: SocialAccount
): Promise<PostMetrics> {
  const encodedUrn = encodeURIComponent(platformPostId);
  const postUrl = `https://api.linkedin.com/rest/posts/${encodedUrn}`;

  const headers = {
    'Authorization': `Bearer ${accessToken}`,
    'X-Restli-Protocol-Version': '2.0.0',
    'LinkedIn-Version': '202401',
  };

  const postResponse = await fetch(postUrl, { method: 'GET', headers });

  if (!postResponse.ok) {
    throw new Error(`LinkedIn API error (${postResponse.status}): ${await postResponse.text()}`);
  }

  const postData = await postResponse.json() as {
    likeCount?: number;
    commentCount?: number;
    repostCount?: number;
    impressionCount?: number;
    clickCount?: number;
  };

  let impressions = postData.impressionCount ?? 0;
  let clicks = postData.clickCount ?? 0;

  // Try share statistics for impressions
  if (impressions === 0) {
    try {
      const stats = await fetchShareStatistics(account, platformPostId, headers);
      if (stats) {
        impressions = stats.impressions;
        clicks = stats.clicks || clicks;
      }
    } catch {
      // Ignore stats errors in retry path
    }
  }

  return {
    likes: postData.likeCount ?? 0,
    comments: postData.commentCount ?? 0,
    shares: postData.repostCount ?? 0,
    impressions,
    clicks: clicks || undefined,
  };
}
