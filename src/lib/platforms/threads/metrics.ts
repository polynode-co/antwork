import type { SocialAccount, PostMetrics } from '@/types/database';
import { refreshThreadsToken, isThreadsTokenExpired } from './token';

/**
 * Fetch engagement metrics for a published Threads post.
 * Uses Threads Graph API v1.0 — media fields + insights.
 */
export async function fetchThreadsMetrics(
  account: SocialAccount,
  platformPostId: string
): Promise<PostMetrics> {
  if (isThreadsTokenExpired(account) && account.accessToken) {
    try {
      await refreshThreadsToken(account);
    } catch (error) {
      console.warn(`Threads token refresh failed for metrics fetch:`, error);
    }
  }

  if (!account.accessToken) {
    throw new Error(`No Threads access token found for account: ${account.accountName}`);
  }

  // Fetch basic media fields
  const mediaUrl = `https://graph.threads.net/v1.0/${platformPostId}?fields=like_count,reply_count,repost_count,quote_count&access_token=${account.accessToken}`;
  const mediaResponse = await fetch(mediaUrl);

  if (!mediaResponse.ok) {
    const errorText = await mediaResponse.text();
    throw new Error(`Threads API error (${mediaResponse.status}): ${errorText}`);
  }

  const mediaData = await mediaResponse.json() as {
    like_count?: number;
    reply_count?: number;
    repost_count?: number;
    quote_count?: number;
  };

  // Fetch insights for views/reach
  let impressions = 0;
  let reach = 0;

  try {
    const insightsUrl = `https://graph.threads.net/v1.0/${platformPostId}/insights?metric=views,reach&access_token=${account.accessToken}`;
    const insightsResponse = await fetch(insightsUrl);

    if (insightsResponse.ok) {
      const insightsData = await insightsResponse.json() as {
        data?: Array<{ name: string; values: Array<{ value: number }> }>;
      };

      for (const metric of insightsData.data || []) {
        const value = metric.values?.[0]?.value ?? 0;
        switch (metric.name) {
          case 'views': impressions = value; break;
          case 'reach': reach = value; break;
        }
      }
    }
  } catch (error) {
    console.warn(`Threads insights not available for post ${platformPostId}:`, error);
  }

  return {
    likes: mediaData.like_count ?? 0,
    comments: mediaData.reply_count ?? 0,
    shares: (mediaData.repost_count ?? 0) + (mediaData.quote_count ?? 0),
    impressions,
    reach: reach || undefined,
  };
}
