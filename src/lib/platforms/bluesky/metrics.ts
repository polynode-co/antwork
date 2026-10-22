import type { SocialAccount } from '@/types/database';
import { fetchMetricsJson, unreadablePost, type MetricsFetchResult } from '../common/metrics-fetch';
import { BLUESKY_PUBLIC_APPVIEW } from './api';
import { decodePostId } from './post-uri';

interface PostView {
  uri: string;
  likeCount?: number;
  repostCount?: number;
  replyCount?: number;
  quoteCount?: number;
}

/**
 * A Bluesky post's counters, from the public AppView: `app.bsky.feed.getPosts`.
 * Public data, so no token and no refresh.
 *
 * Bluesky has no impressions or views at all, for anyone. That is a platform
 * gap declared in `metrics/capabilities.ts`, not a read failure, so the field
 * is not listed as `unavailable` here: it is simply never measured.
 *
 * `getPosts` takes up to 25 uris; the registry calls fetchers one post at a
 * time, so this sends one. Batching would mean a second fetcher shape for one
 * platform.
 */
export async function fetchBlueskyMetrics(_account: SocialAccount, platformPostId: string): Promise<MetricsFetchResult> {
  const { uri } = decodePostId(platformPostId);
  const url = new URL('/xrpc/app.bsky.feed.getPosts', BLUESKY_PUBLIC_APPVIEW);
  url.searchParams.append('uris', uri);
  const data = await fetchMetricsJson<{ posts?: PostView[] }>(url.toString(), {}, 'bluesky');
  const view = data.posts?.find((p) => p.uri === uri);
  // Deleted, or taken down: the AppView leaves it out rather than erroring.
  if (!view) return unreadablePost('not_found');

  return {
    likes: view.likeCount ?? 0,
    comments: view.replyCount ?? 0,
    // Reposts and quotes are both the post being passed on, as on Threads.
    shares: (view.repostCount ?? 0) + (view.quoteCount ?? 0),
    impressions: 0,
  };
}
