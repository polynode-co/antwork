import type { SocialAccount } from '@/types/database';
import type { MetricsFetchContext, MetricsFetchResult } from './common/metrics-fetch';
import { fetchXMetrics } from './x/metrics';
import { fetchInstagramMetrics } from './instagram/metrics';
import { fetchFacebookMetrics } from './facebook/metrics';
import { fetchLinkedInMetrics } from './linkedin/metrics';
import { fetchThreadsMetrics } from './threads/metrics';
import { fetchYouTubeMetrics } from './youtube/metrics';
import { fetchTikTokMetrics } from './tiktok/metrics';
import { fetchPinterestMetrics } from './pinterest/metrics';
import { fetchBlueskyMetrics } from './bluesky/metrics';
import { fetchMastodonMetrics } from './mastodon/metrics';

/**
 * A fetcher returns the post's cumulative counters, optionally naming the
 * fields this read could not establish (`unavailable`). Fetchers that never set
 * `unavailable` are asserting every number they return is real — see
 * `MetricsFetchResult` for why that distinction matters.
 */
export type MetricsFetcher = (
  account: SocialAccount,
  platformPostId: string,
  context?: MetricsFetchContext,
) => Promise<MetricsFetchResult>;

/**
 * Platforms that support metrics fetching.
 *
 * Discord is absent on purpose: Discord counts no views at all, and reading
 * reactions back off each webhook message was left out of v1, so its posts
 * carry no metrics rather than zeros.
 *
 * Telegram is absent on purpose: the Bot API exposes no statistics for a
 * channel post (views, reactions and forwards are in the Telegram app only),
 * so its posts carry no metrics and nothing is fetched.
 *
 * Slack is absent on purpose: Slack's Web API reports no views for a
 * message, and reading its reactions and replies back was left out of v1.
 *
 * Google Business Profile is absent on purpose: Google reports no metrics for
 * a single update, only location-wide daily series (Business Profile
 * Performance API), which do not fit a per-post table.
 */
export const METRICS_SUPPORTED_PLATFORMS = ['x', 'instagram', 'facebook', 'linkedin', 'threads', 'youtube', 'tiktok', 'pinterest', 'bluesky', 'mastodon'] as const;

export type MetricsSupportedPlatform = typeof METRICS_SUPPORTED_PLATFORMS[number];

/**
 * Registry mapping platform name to its metrics fetcher function.
 */
export const METRICS_FETCHERS: Record<MetricsSupportedPlatform, MetricsFetcher> = {
  x: fetchXMetrics,
  instagram: fetchInstagramMetrics,
  facebook: fetchFacebookMetrics,
  linkedin: fetchLinkedInMetrics,
  threads: fetchThreadsMetrics,
  youtube: fetchYouTubeMetrics,
  tiktok: fetchTikTokMetrics,
  pinterest: fetchPinterestMetrics,
  bluesky: fetchBlueskyMetrics,
  mastodon: fetchMastodonMetrics,
};

/**
 * Check if a platform supports metrics fetching.
 */
export function isMetricsSupportedPlatform(platform: string): platform is MetricsSupportedPlatform {
  return (METRICS_SUPPORTED_PLATFORMS as readonly string[]).includes(platform);
}
