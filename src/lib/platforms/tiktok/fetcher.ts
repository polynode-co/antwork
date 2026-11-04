import type { SocialAccount, PlatformPost } from '@/types/database';
import { refreshTikTokToken } from './token';
import { parseTikTokBody, TIKTOK_SCOPE_NOT_AUTHORIZED, tiktokErrorCode } from './api-error';

const LIST_FIELDS = [
  'id',
  'title',
  'video_description',
  'create_time',
  'share_url',
  'like_count',
  'comment_count',
  'share_count',
  'view_count',
].join(',');
const VIDEO_LIST_URL = `https://open.tiktokapis.com/v2/video/list/?fields=${LIST_FIELDS}`;
/** TikTok's ceiling for `max_count`. */
const PAGE_SIZE = 20;

interface TikTokVideo {
  id?: string;
  title?: string;
  video_description?: string;
  create_time?: number;
  share_url?: string;
  like_count?: number;
  comment_count?: number;
  share_count?: number;
  view_count?: number;
}

interface TikTokVideoListResponse {
  data?: { videos?: TikTokVideo[]; cursor?: number; has_more?: boolean };
  error?: { code?: string; message?: string };
}

/**
 * The account's own public videos, newest first, from List Videos:
 * `POST /v2/video/list/` (`video.list`).
 * https://developers.tiktok.com/doc/tiktok-api-v2-video-list
 *
 * A token connected before the connect asked for it may lack the scope and answers
 * `scope_not_authorized`; that is the account's state, not our failure, so it
 * reads as no posts (as every fetcher does for a platform refusal) and the
 * owner gets the videos after a reconnect.
 */
export async function fetchHistoricalPosts(
  account: SocialAccount,
  options?: { maxPosts?: number; sinceDate?: Date }
): Promise<PlatformPost[]> {
  const maxPosts = options?.maxPosts || 50;
  const since = options?.sinceDate?.getTime();

  // `fetchPlatformPosts` refreshed an expiring token before calling this; a
  // 401 below still gets one refresh.
  let token = account.accessToken;
  if (!token) return [];

  const posts: PlatformPost[] = [];
  let cursor: number | undefined;
  let refreshed = false;

  while (posts.length < maxPosts) {
    let response = await listVideos(token, Math.min(PAGE_SIZE, maxPosts - posts.length), cursor);
    let body = parseTikTokBody(await response.text()) as TikTokVideoListResponse | null;

    if (response.status === 401 && tiktokErrorCode(body) !== TIKTOK_SCOPE_NOT_AUTHORIZED && account.refreshToken && !refreshed) {
      refreshed = true;
      token = await refreshTikTokToken(account);
      response = await listVideos(token, Math.min(PAGE_SIZE, maxPosts - posts.length), cursor);
      body = parseTikTokBody(await response.text()) as TikTokVideoListResponse | null;
    }

    const code = tiktokErrorCode(body);
    if (code === TIKTOK_SCOPE_NOT_AUTHORIZED) {
      console.warn(`[TikTok Fetcher] ${account.id} lacks video.list; reconnect to read its videos`);
      return posts;
    }
    if (!response.ok || code) {
      console.error(`[TikTok Fetcher] List Videos ${response.status} ${code ?? ''} for ${account.id}`);
      return posts;
    }

    const page = body?.data?.videos ?? [];
    for (const video of page) {
      const post = toPlatformPost(account, video);
      if (!post) continue;
      if (since && post.publishedAt.getTime() < since) return posts;
      posts.push(post);
      if (posts.length >= maxPosts) break;
    }

    if (!body?.data?.has_more || page.length === 0 || body.data.cursor === undefined) break;
    cursor = body.data.cursor;
  }

  return posts;
}

function listVideos(token: string, maxCount: number, cursor?: number): Promise<Response> {
  return fetch(VIDEO_LIST_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cursor === undefined ? { max_count: maxCount } : { max_count: maxCount, cursor }),
  });
}

/** One listed video as a post; null for one without an id or any text. */
export function toPlatformPost(account: SocialAccount, video: TikTokVideo): PlatformPost | null {
  if (!video.id) return null;
  // The caption is `video_description`; `title` is set only on photo posts and
  // some older videos, and repeats the caption's start when it is.
  const description = video.video_description?.trim() ?? '';
  const title = video.title?.trim() ?? '';
  const text = description || title;
  if (!text) return null;

  return {
    id: '',
    workspaceId: account.workspaceId,
    socialAccountId: account.id,
    platform: 'tiktok',
    platformPostId: video.id,
    text,
    mediaType: 'video',
    engagementMetrics: {
      likes: video.like_count ?? 0,
      comments: video.comment_count ?? 0,
      shares: video.share_count ?? 0,
      views: video.view_count ?? 0,
    },
    publishedAt: new Date((video.create_time ?? 0) * 1000),
    fetchedAt: new Date(),
    permalink: video.share_url,
  };
}
