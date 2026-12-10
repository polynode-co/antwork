import type { SocialAccount, PlatformPost } from '@/types/database';
import { instanceUrlFor, mastodon, remoteAccountId, tokenFor } from './api';
import { statusHtmlToText } from './text';
import { mediaUrlsOf, wholeSeconds } from '@/lib/platforms/common/platform-post-media';

interface StatusItem {
  id: string;
  created_at?: string;
  url?: string | null;
  uri?: string;
  content?: string;
  visibility?: string;
  reblog?: unknown;
  in_reply_to_id?: string | null;
  media_attachments?: Array<{ type?: string; url?: string | null; meta?: { original?: { duration?: number } } | null }>;
  favourites_count?: number;
  reblogs_count?: number;
  replies_count?: number;
}

const PAGE_SIZE = 40;

/**
 * The first video's length (`meta.original.duration`, seconds). No preview
 * image: each instance serves its media from its own host, which the preview
 * links do not read (`media/preview-url.ts`).
 */
export function mastodonDuration(item: StatusItem): { durationSeconds?: number } {
  const video = (item.media_attachments ?? []).find((m) => m.type === 'video' || m.type === 'gifv');
  const durationSeconds = wholeSeconds(video?.meta?.original?.duration);
  return durationSeconds ? { durationSeconds } : {};
}

function mediaTypeOf(item: StatusItem): PlatformPost['mediaType'] {
  const types = (item.media_attachments ?? []).map((m) => m.type);
  if (types.some((t) => t === 'video' || t === 'gifv')) return 'video';
  if (types.includes('image')) return 'image';
  return 'text';
}

/**
 * The account's own recent posts, for `get_post_context` and
 * `fetch_platform_posts`: `GET /api/v1/accounts/:id/statuses` without replies
 * and boosts, which are not the account's voice. Paged with `max_id`.
 */
export async function fetchHistoricalPosts(
  account: SocialAccount,
  options?: { maxPosts?: number; sinceDate?: Date },
): Promise<PlatformPost[]> {
  const maxPosts = options?.maxPosts || 50;
  const origin = instanceUrlFor(account);
  const token = tokenFor(account);
  const path = `/api/v1/accounts/${encodeURIComponent(remoteAccountId(account))}/statuses`;
  const posts: PlatformPost[] = [];
  let maxId: string | undefined;

  while (posts.length < maxPosts) {
    const page = await mastodon<StatusItem[]>(origin, path, {
      token,
      params: {
        exclude_replies: 'true',
        exclude_reblogs: 'true',
        limit: String(Math.min(PAGE_SIZE, maxPosts - posts.length)),
        max_id: maxId,
      },
    });
    if (!Array.isArray(page) || page.length === 0) break;

    for (const item of page) {
      if (item.reblog) continue;
      const text = statusHtmlToText(item.content);
      if (!text) continue;
      const publishedAt = new Date(item.created_at || Date.now());
      if (options?.sinceDate && publishedAt < options.sinceDate) return posts;

      posts.push({
        id: '',
        workspaceId: account.workspaceId,
        socialAccountId: account.id,
        platform: 'mastodon',
        platformPostId: item.id,
        text,
        mediaType: mediaTypeOf(item),
        engagementMetrics: {
          likes: item.favourites_count ?? 0,
          comments: item.replies_count ?? 0,
          shares: item.reblogs_count ?? 0,
        },
        publishedAt,
        fetchedAt: new Date(),
        permalink: item.url || item.uri || undefined,
        mediaUrls: mediaUrlsOf((item.media_attachments ?? []).map((m) => m.url)),
        ...mastodonDuration(item),
      });
      if (posts.length >= maxPosts) break;
    }

    maxId = page[page.length - 1].id;
    if (page.length < PAGE_SIZE) break;
  }

  return posts;
}
