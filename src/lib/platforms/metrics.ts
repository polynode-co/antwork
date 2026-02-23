import type { SocialAccount, PostMetrics } from '@/types/database';
import { fetchXMetrics } from './x/metrics';
import { fetchInstagramMetrics } from './instagram/metrics';
import { fetchFacebookMetrics } from './facebook/metrics';
import { fetchLinkedInMetrics } from './linkedin/metrics';
import { fetchThreadsMetrics } from './threads/metrics';
import { fetchYouTubeMetrics } from './youtube/metrics';
import { fetchTikTokMetrics } from './tiktok/metrics';
import { fetchPinterestMetrics } from './pinterest/metrics';

export type MetricsFetcher = (account: SocialAccount, platformPostId: string) => Promise<PostMetrics>;

/**
 * Platforms that support metrics fetching.
 */
export const METRICS_SUPPORTED_PLATFORMS = ['x', 'instagram', 'facebook', 'linkedin', 'threads', 'youtube', 'tiktok', 'pinterest'] as const;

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
};

/**
 * Check if a platform supports metrics fetching.
 */
export function isMetricsSupportedPlatform(platform: string): platform is MetricsSupportedPlatform {
  return (METRICS_SUPPORTED_PLATFORMS as readonly string[]).includes(platform);
}
