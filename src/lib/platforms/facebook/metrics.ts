import type { SocialAccount, PostMetrics } from '@/types/database';

/**
 * Fetch engagement metrics for a published Facebook post.
 * Uses Facebook Graph API - post fields + insights endpoint.
 * Facebook uses long-lived tokens that don't need manual refresh.
 */
export async function fetchFacebookMetrics(
  account: SocialAccount,
  platformPostId: string
): Promise<PostMetrics> {
  if (!account.accessToken) {
    throw new Error(`No Facebook access token found for account: ${account.accountName}`);
  }

  // Fetch basic post fields: reactions, comments, shares
  const fieldsUrl = `https://graph.facebook.com/v18.0/${platformPostId}?fields=reactions.summary(true),comments.summary(true),shares&access_token=${account.accessToken}`;
  const fieldsResponse = await fetch(fieldsUrl);

  if (!fieldsResponse.ok) {
    const errorText = await fieldsResponse.text();
    throw new Error(`Facebook API error (${fieldsResponse.status}): ${errorText}`);
  }

  const fieldsData = await fieldsResponse.json() as {
    reactions?: { summary?: { total_count?: number } };
    comments?: { summary?: { total_count?: number } };
    shares?: { count?: number };
  };

  // Fetch insights for impressions and reach
  let impressions = 0;
  let reach = 0;

  try {
    const insightsUrl = `https://graph.facebook.com/v18.0/${platformPostId}/insights?metric=post_impressions,post_reactions_by_type_total,post_engaged_users&access_token=${account.accessToken}`;
    const insightsResponse = await fetch(insightsUrl);

    if (insightsResponse.ok) {
      const insightsData = await insightsResponse.json() as {
        data?: Array<{
          name: string;
          values: Array<{ value: number | Record<string, number> }>;
        }>;
      };

      for (const metric of insightsData.data || []) {
        const value = metric.values?.[0]?.value;
        if (typeof value === 'number') {
          switch (metric.name) {
            case 'post_impressions': impressions = value; break;
            case 'post_engaged_users': reach = value; break;
          }
        }
      }
    }
  } catch (error) {
    console.warn(`Facebook insights not available for post ${platformPostId}:`, error);
  }

  return {
    likes: fieldsData.reactions?.summary?.total_count ?? 0,
    comments: fieldsData.comments?.summary?.total_count ?? 0,
    shares: fieldsData.shares?.count ?? 0,
    impressions,
    reach: reach || undefined,
  };
}
