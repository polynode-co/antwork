import type { SocialAccount } from '@/types/database';
import { unreadablePost, type MetricsFetchResult } from '../common/metrics-fetch';
import { refreshXToken, isXTokenExpired } from './token';

/**
 * Fetch engagement metrics for a published X (Twitter) post.
 * Uses X API v2 tweet lookup with public_metrics and non_public_metrics fields.
 */
export async function fetchXMetrics(
  account: SocialAccount,
  platformPostId: string
): Promise<MetricsFetchResult> {
  // Refresh token if needed
  if (isXTokenExpired(account) && account.refreshToken) {
    try {
      await refreshXToken(account);
    } catch (error) {
      // error-reporting: log-only — a stale metric is preferable to a failed
      // read; the publish path refreshes properly
      console.warn(`X token refresh failed for metrics fetch:`, error);
    }
  }

  if (!account.accessToken) {
    throw new Error(`No X access token found for account: ${account.accountName}`);
  }

  const fields = 'public_metrics,non_public_metrics';
  const url = `https://api.x.com/2/tweets/${platformPostId}?tweet.fields=${fields}`;

  const response = await fetch(url, {
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${account.accessToken}`,
    },
  });

  if (!response.ok) {
    const errorText = await response.text();

    // Retry with refreshed token on 401
    if (response.status === 401 && account.refreshToken) {
      const newToken = await refreshXToken(account);
      const retryResponse = await fetch(url, {
        method: 'GET',
        headers: { 'Authorization': `Bearer ${newToken}` },
      });
      if (!retryResponse.ok) {
        throw new Error(`X API error (${retryResponse.status}): ${await retryResponse.text()}`);
      }
      const retryData = await retryResponse.json();
      return mapXMetrics(retryData);
    }

    throw new Error(`X API error (${response.status}): ${errorText}`);
  }

  const data = await response.json();
  return mapXMetrics(data);
}

function mapXMetrics(data: {
  data?: {
    public_metrics?: {
      like_count?: number;
      reply_count?: number;
      retweet_count?: number;
      impression_count?: number;
      bookmark_count?: number;
      quote_count?: number;
    };
    non_public_metrics?: {
      impression_count?: number;
      url_link_clicks?: number;
      user_profile_clicks?: number;
    };
  };
}): MetricsFetchResult {
  // A deleted or protected tweet comes back 200 with an `errors` array and no
  // `data`. Reading that as zeros stored a real-looking post nobody saw.
  if (!data.data) return unreadablePost('not_found');

  const pub = data.data?.public_metrics;
  const nonPub = data.data?.non_public_metrics;

  const base: MetricsFetchResult = {
    likes: pub?.like_count ?? 0,
    comments: pub?.reply_count ?? 0,
    // Reposts + quotes, as stored since the first X read: changing it would
    // change every stored `shares` and the engagement built on it. Quotes are
    // also kept on their own, so reposts alone are `shares - quotes`.
    shares: (pub?.retweet_count ?? 0) + (pub?.quote_count ?? 0),
    impressions: 0,
    bookmarks: pub?.bookmark_count ?? 0,
  };
  if (typeof pub?.quote_count === 'number') base.quotes = pub.quote_count;

  /**
   * Impressions need `non_public_metrics`, which X only returns for the
   * authoring account on an OAuth2 user-context token.
   *
   * This used to end `?? pub?.impression_count ?? 0`, and that final `0` is a
   * fabrication: it means "this token cannot see impressions", not "nobody saw
   * the post". It then became the denominator of the engagement rate. Reporting
   * it as unavailable lets the page say "requires elevated scope" instead of
   * showing a post with 8 likes and 0 views.
   */
  const impressions = nonPub?.impression_count ?? pub?.impression_count;

  /**
   * Link and profile clicks exist ONLY in `non_public_metrics` (the public set
   * has neither), so they are read only when X returned that object: the
   * authoring account, on a user-context token, for a post under 30 days old.
   * Absent otherwise, never 0. The capability overlay for `x:basic` then calls
   * them "requires elevated scope", the same as impressions.
   * https://docs.x.com/x-api/fundamentals/metrics
   *
   * Not read: per-video playback counts. They need
   * `expansions=attachments.media_keys&media.fields=...` on this same request,
   * and X bills per resource returned without saying whether an expanded media
   * object is one; every read is billed, so it is not widened on a guess.
   */
  if (nonPub) {
    if (typeof nonPub.url_link_clicks === 'number') base.linkClicks = nonPub.url_link_clicks;
    if (typeof nonPub.user_profile_clicks === 'number') base.profileVisits = nonPub.user_profile_clicks;
  }

  if (typeof impressions === 'number') {
    base.impressions = impressions;
    base.basis = { impressions: 'impressions' };
    return base;
  }

  return { ...base, unavailable: ['impressions'] };
}
