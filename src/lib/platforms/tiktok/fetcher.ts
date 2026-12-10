import type { SocialAccount, PlatformPost } from '@/types/database';
import { refreshTikTokToken } from './token';
import { firstHttpsUrl, wholeSeconds } from '@/lib/platforms/common/platform-post-media';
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
  // The video's cover (a signed URL that expires within hours) and its length
  // in seconds: both in video.list's own fields.
  'cover_image_url',
  'duration',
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
  cover_image_url?: string;
  duration?: number;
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
  return (await readVideos(account, { maxPosts: options?.maxPosts, since: options?.sinceDate?.getTime() })).posts;
}

/**
 * Up to `maxPosts` of the account's videos, newest first, older than
 * `cursor` (List Videos' own `cursor` from a previous page, a timestamp).
 * `nextCursor` is set only when TikTok says there are older ones (`has_more`),
 * so the last page has none.
 */
export async function fetchPostsPage(
  account: SocialAccount,
  options?: { maxPosts?: number; cursor?: string }
): Promise<{ posts: PlatformPost[]; nextCursor?: string }> {
  const raw = options?.cursor;
  const cursor = raw && /^\d+$/.test(raw) ? Number(raw) : undefined;
  return readVideos(account, { maxPosts: options?.maxPosts, cursor });
}

async function readVideos(
  account: SocialAccount,
  options: { maxPosts?: number; since?: number; cursor?: number }
): Promise<{ posts: PlatformPost[]; nextCursor?: string }> {
  const maxPosts = options.maxPosts || 50;
  const since = options.since;

  // `fetchPlatformPosts` refreshed an expiring token before calling this; a
  // 401 below still gets one refresh.
  let token = account.accessToken;
  if (!token) return { posts: [] };

  const posts: PlatformPost[] = [];
  let cursor: number | undefined = options.cursor;
  let refreshed = false;
  // Where the next read starts, while TikTok says older videos exist.
  let nextCursor: string | undefined;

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
      return { posts };
    }
    if (!response.ok || code) {
      console.error(`[TikTok Fetcher] List Videos ${response.status} ${code ?? ''} for ${account.id}`);
      // A later page failed: the videos so far come back, and the page that
      // failed is where the next read starts.
      return { posts, ...(posts.length && cursor !== undefined ? { nextCursor: String(cursor) } : {}) };
    }

    const page = body?.data?.videos ?? [];
    for (const video of page) {
      const post = toPlatformPost(account, video);
      if (!post) continue;
      if (since && post.publishedAt.getTime() < since) return { posts };
      posts.push(post);
      // A page asks for no more than are still wanted, so this stops on its
      // last video and the page's cursor loses nothing.
      if (posts.length >= maxPosts) break;
    }

    const next = body?.data?.has_more && page.length > 0 ? body.data.cursor : undefined;
    nextCursor = next === undefined ? undefined : String(next);
    if (next === undefined) break;
    cursor = next;
  }

  return { posts, ...(nextCursor ? { nextCursor } : {}) };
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
  const previewImageUrl = firstHttpsUrl([video.cover_image_url]);
  const durationSeconds = wholeSeconds(video.duration);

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
    ...(previewImageUrl ? { previewImageUrl } : {}),
    ...(durationSeconds ? { durationSeconds } : {}),
  };
}
