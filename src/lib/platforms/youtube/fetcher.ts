import type { SocialAccount, PlatformPost } from '@/types/database';
import { refreshYouTubeToken, isYouTubeTokenExpired } from './token';
import { sleep } from '@/lib/utils';
import { isoDurationSeconds } from '@/lib/platforms/common/platform-post-media';

/**
 * When YouTube will publish a video scheduled in Studio, or undefined for one
 * that is not scheduled. A scheduled video is `private` with a `publishAt`;
 * YouTube clears `publishAt` once it publishes it. A private video without
 * one, or whose `publishAt` has passed, is not scheduled.
 */
export function youtubeScheduledFor(
  status: { privacyStatus?: string; publishAt?: string } | undefined,
  now: number = Date.now()
): Date | undefined {
  if (status?.privacyStatus !== 'private' || !status.publishAt) return undefined;
  const at = new Date(status.publishAt);
  return Number.isNaN(at.getTime()) || at.getTime() <= now ? undefined : at;
}

type Thumbnail = { url?: string };

/**
 * A video's preview image (the 320x180 `medium` thumbnail, else any) and its
 * length, from the videos.list item already read.
 */
export function youtubePreview(video: {
  snippet?: { thumbnails?: Record<string, Thumbnail | undefined> };
  contentDetails?: { duration?: string };
}): Pick<PlatformPost, 'previewImageUrl' | 'durationSeconds'> {
  const thumbs = video.snippet?.thumbnails ?? {};
  const previewImageUrl = [thumbs.medium, thumbs.high, thumbs.default, thumbs.standard].find((t) => t?.url)?.url;
  const durationSeconds = isoDurationSeconds(video.contentDetails?.duration);
  return { ...(previewImageUrl ? { previewImageUrl } : {}), ...(durationSeconds ? { durationSeconds } : {}) };
}

export async function fetchHistoricalPosts(
  account: SocialAccount,
  options?: { maxPosts?: number; sinceDate?: Date }
): Promise<PlatformPost[]> {
  const maxPosts = options?.maxPosts || 50;

  let accessToken = account.accessToken!;
  if (isYouTubeTokenExpired(account)) {
    accessToken = await refreshYouTubeToken(account);
  }

  // Step 1: Get the uploads playlist ID
  const channelRes = await fetch(
    `https://www.googleapis.com/youtube/v3/channels?part=contentDetails&mine=true`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );

  if (!channelRes.ok) {
    console.error(`[YouTube Fetcher] Channel error ${channelRes.status}:`, await channelRes.text());
    return [];
  }

  const channelData = await channelRes.json();
  const uploadsPlaylistId = channelData.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
  if (!uploadsPlaylistId) {
    console.log('[YouTube Fetcher] No uploads playlist found');
    return [];
  }

  // Step 2: Get video IDs from uploads playlist
  const videoIds: string[] = [];
  let pageToken: string | undefined;

  while (videoIds.length < maxPosts) {
    const params = new URLSearchParams({
      part: 'snippet',
      playlistId: uploadsPlaylistId,
      maxResults: String(Math.min(50, maxPosts - videoIds.length)),
    });
    if (pageToken) params.set('pageToken', pageToken);

    const playlistRes = await fetch(
      `https://www.googleapis.com/youtube/v3/playlistItems?${params}`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );

    if (!playlistRes.ok) break;

    const playlistData = await playlistRes.json();
    const items = playlistData.items || [];

    for (const item of items) {
      const videoId = item.snippet?.resourceId?.videoId;
      if (videoId) videoIds.push(videoId);
    }

    pageToken = playlistData.nextPageToken;
    if (!pageToken || items.length === 0) break;
    await sleep(500);
  }

  if (videoIds.length === 0) return [];

  // Step 3: Get video details in batches of 50
  const posts: PlatformPost[] = [];

  for (let i = 0; i < videoIds.length; i += 50) {
    const batch = videoIds.slice(i, i + 50);
    const params = new URLSearchParams({
      // `status`: a video scheduled in Studio comes back here too, private
      // with its `publishAt`, and must not read as published.
      // `contentDetails`: the length. A part costs no extra quota on videos.list.
      part: 'snippet,statistics,status,contentDetails',
      id: batch.join(','),
    });

    const videosRes = await fetch(
      `https://www.googleapis.com/youtube/v3/videos?${params}`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );

    if (!videosRes.ok) break;

    const videosData = await videosRes.json();
    for (const video of videosData.items || []) {
      const title = video.snippet?.title || '';
      const description = video.snippet?.description || '';
      const text = `${title}\n\n${description}`.trim();
      if (!text) continue;
      const scheduledFor = youtubeScheduledFor(video.status);

      posts.push({
        id: '',
        workspaceId: account.workspaceId,
        socialAccountId: account.id,
        platform: 'youtube',
        platformPostId: video.id,
        text,
        mediaType: 'video',
        engagementMetrics: video.statistics
          ? {
              likes: parseInt(video.statistics.likeCount || '0', 10),
              comments: parseInt(video.statistics.commentCount || '0', 10),
              views: parseInt(video.statistics.viewCount || '0', 10),
            }
          : undefined,
        publishedAt: new Date(video.snippet.publishedAt),
        ...(scheduledFor ? { scheduledFor } : {}),
        fetchedAt: new Date(),
        permalink: `https://www.youtube.com/watch?v=${video.id}`,
        ...youtubePreview(video),
      });
    }

    if (i + 50 < videoIds.length) await sleep(500);
  }

  console.log(`[YouTube Fetcher] Fetched ${posts.length} videos for ${account.accountName}`);
  return posts;
}
