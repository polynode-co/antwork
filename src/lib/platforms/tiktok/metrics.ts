import type { SocialAccount } from '@/types/database';
import {
  CUMULATIVE_METRIC_FIELDS,
  MetricsUnavailableError,
  unreadablePost,
  type MetricsFetchResult,
} from '../common/metrics-fetch';
import { refreshTikTokToken } from './token';
import { isTokenExpired } from '../common/token-utils';
import { parseTikTokBody, TIKTOK_SCOPE_NOT_AUTHORIZED, tiktokErrorCode } from './api-error';

const VIDEO_QUERY_URL =
  'https://open.tiktokapis.com/v2/video/query/?fields=like_count,comment_count,share_count,view_count';

/**
 * Engagement counters for a published TikTok video, from Query Videos:
 * `POST /v2/video/query/` with `filters.video_ids`, which needs `video.list`.
 * https://developers.tiktok.com/doc/tiktok-api-v2-video-query
 *
 * A token connected before 2026-11-04 may lack `video.list`
 * (`src/lib/socials/tiktok-scopes.ts`) and answers 401 `scope_not_authorized`,
 * which is a property of the token, not a failed read: `requiresScopeResult`.
 */
export async function fetchTikTokMetrics(
  account: SocialAccount,
  platformPostId: string
): Promise<MetricsFetchResult> {
  // TikTok tokens expire in 24 hours, refresh if within 1 hour
  if (isTokenExpired(account, 60) && account.refreshToken) {
    try {
      await refreshTikTokToken(account);
    } catch (error) {
      // error-reporting: log-only — a stale metric is preferable to a failed
      // read; the publish path refreshes properly
      console.warn(`TikTok token refresh failed for metrics fetch:`, error);
    }
  }

  if (!account.accessToken) {
    throw new Error(`No TikTok access token found for account: ${account.accountName}`);
  }

  let response = await queryVideo(account.accessToken, platformPostId);
  let body = parseTikTokBody(await response.text());

  if (tiktokErrorCode(body) === TIKTOK_SCOPE_NOT_AUTHORIZED) return requiresScopeResult();

  if (response.status === 401 && account.refreshToken) {
    const newToken = await refreshTikTokToken(account);
    response = await queryVideo(newToken, platformPostId);
    body = parseTikTokBody(await response.text());
    if (tiktokErrorCode(body) === TIKTOK_SCOPE_NOT_AUTHORIZED) return requiresScopeResult();
  }

  if (!response.ok) {
    throw new MetricsUnavailableError('tiktok', response.status, tiktokErrorCode(body) ?? 'http_error');
  }

  return mapTikTokMetrics(body as TikTokVideoQueryResponse);
}

function queryVideo(token: string, videoId: string): Promise<Response> {
  return fetch(VIDEO_QUERY_URL, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ filters: { video_ids: [videoId] } }),
  });
}

/**
 * The token cannot read video stats. Every field unavailable and no `basis`,
 * which is what `capabilityVariantFor` reads as `tiktok:basic`: the cells say
 * `requires_elevated_scope` and the monotonic guard keeps anything measured
 * before. Tallied as `tiktok:requires_scope`, not counted as a failure.
 */
export function requiresScopeResult(): MetricsFetchResult {
  return {
    likes: 0,
    comments: 0,
    shares: 0,
    impressions: 0,
    unavailable: [...CUMULATIVE_METRIC_FIELDS],
    unavailableReason: 'requires_scope',
  };
}

interface TikTokVideoQueryResponse {
  error?: { code?: string; message?: string };
  data?: {
    videos?: Array<{
      like_count?: number;
      comment_count?: number;
      share_count?: number;
      view_count?: number;
    }>;
  };
}

function mapTikTokMetrics(data: TikTokVideoQueryResponse | null): MetricsFetchResult {
  // TikTok reports API failures in the body of a 200, with `error.code` set to
  // anything but "ok". It was never checked, so a failed read was all zeros.
  const code = tiktokErrorCode(data);
  if (code) throw new MetricsUnavailableError('tiktok', 200, code);

  const video = data?.data?.videos?.[0];
  // An empty list is a deleted or private video, not one with no views.
  if (!video) return unreadablePost('not_found');

  return {
    likes: video.like_count ?? 0,
    comments: video.comment_count ?? 0,
    shares: video.share_count ?? 0,
    impressions: video.view_count ?? 0,
    // view_count is views. Same field name as LinkedIn impressions, different
    // quantity — the basis is what stops them being added together. Its
    // presence is also what marks the read `tiktok:elevated`.
    basis: { impressions: 'views' },
  };
}
