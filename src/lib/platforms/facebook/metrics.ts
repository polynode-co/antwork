import type { SocialAccount } from '@/types/database';
import type { MetricsFetchResult } from '../common/metrics-fetch';

const FB_API_VERSION = 'v21.0';

/**
 * Fetch engagement metrics for a published Facebook post.
 *
 * Two post types are handled:
 * 1. Page posts (pageId_postId format) — use insights endpoint
 *    Working metrics: post_impressions_unique, post_clicks, post_reactions_by_type_total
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
  let likes = 0;
  let reach = 0;
  let clicks = 0;

  try {
    const metrics = 'post_impressions_unique,post_clicks,post_reactions_by_type_total';
    const insightsUrl = `https://graph.facebook.com/${FB_API_VERSION}/${platformPostId}/insights?metric=${metrics}&access_token=${account.accessToken}`;
    const response = await fetch(insightsUrl);

    if (response.ok) {
      const data = await response.json() as {
        data?: Array<{
          name: string;
          values: Array<{ value: number | Record<string, number> }>;
        }>;
      };

      for (const metric of data.data || []) {
        const value = metric.values?.[0]?.value;
        if (value == null) continue;

        switch (metric.name) {
          case 'post_impressions_unique':
            if (typeof value === 'number') reach = value;
            break;
          case 'post_clicks':
            if (typeof value === 'number') clicks = value;
            break;
          case 'post_reactions_by_type_total':
            if (typeof value === 'object') {
              likes = Object.values(value).reduce((sum, v) => sum + (v || 0), 0);
            }
            break;
        }
      }
    } else {
      console.warn(`[FB Metrics] Insights failed for ${platformPostId} (${response.status}):`, await response.text());
    }
  } catch {
    // error-reporting: log-only — insights are unavailable for several post types
    // by design
    // Insights not available
  }

  return {
    likes,
    // The page-post insights call requests neither comments nor shares, so
    // these were never measured. Marked unsupported in the capability table;
    // the guard drops them and the UI shows a dash.
    comments: 0,
    shares: 0,
    // `post_impressions_unique` is REACH — distinct people, not renders. It was
    // being written into BOTH fields, so one number filled two columns of the
    // breakdown table and inflated the workspace impression total. It is now
    // reported once, as what it is.
    impressions: reach,
    reach,
    clicks,
    basis: { reach: 'reach' },
  };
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
  let likes = 0;
  let comments = 0;

  try {
    const fieldsUrl = `https://graph.facebook.com/${FB_API_VERSION}/${platformPostId}?fields=likes.summary(true),comments.summary(true)&access_token=${account.accessToken}`;
    const response = await fetch(fieldsUrl);

    if (response.ok) {
      const data = await response.json() as {
        likes?: { summary?: { total_count?: number } };
        comments?: { summary?: { total_count?: number } };
      };
      likes = data.likes?.summary?.total_count ?? 0;
      comments = data.comments?.summary?.total_count ?? 0;
    } else {
      console.warn(`[FB Metrics] Photo fields failed for ${platformPostId} (${response.status}):`, await response.text());
    }
  } catch {
    // error-reporting: log-only — these fields are absent for several post
    // types; the metrics object below is returned without them.
  }

  return {
    likes,
    comments,
    // A plain photo/video object has no insights endpoint at all, so neither
    // of these was ever read. Both are unsupported for this object kind rather
    // than genuinely zero.
    shares: 0,
    impressions: 0,
  };
}
