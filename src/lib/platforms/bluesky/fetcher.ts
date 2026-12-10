import type { SocialAccount, PlatformPost } from '@/types/database';
import { BLUESKY_PUBLIC_APPVIEW, xrpc } from './api';
import { encodePostId, postWebUrl } from './post-uri';
import { firstHttpsUrl, mediaUrlsOf, previewOf } from '@/lib/platforms/common/platform-post-media';

type BlueskyEmbed = { $type?: string; images?: Array<{ fullsize?: string; thumb?: string }>; thumbnail?: string };

/** A post's preview image: its first image's small `thumb`, else its video's thumbnail. No length is given. */
export function blueskyPreview(embed: (BlueskyEmbed & { media?: BlueskyEmbed }) | undefined): string | undefined {
  const own = embed?.images?.length || embed?.thumbnail ? embed : embed?.media;
  return firstHttpsUrl([own?.images?.[0]?.thumb, own?.images?.[0]?.fullsize, own?.thumbnail]);
}

interface FeedItem {
  post: {
    uri: string;
    cid: string;
    author?: { did?: string; handle?: string };
    record?: { text?: string; createdAt?: string };
    /**
     * `images` on an image post; `media.images` on a post with images and a
     * quote. A video's view has its `thumbnail` (`media.thumbnail` with a quote).
     */
    embed?: BlueskyEmbed & { media?: BlueskyEmbed };
    likeCount?: number;
    replyCount?: number;
    repostCount?: number;
    quoteCount?: number;
    indexedAt?: string;
  };
  reason?: { $type?: string };
}

function mediaTypeOf(embedType: string | undefined): PlatformPost['mediaType'] {
  if (!embedType) return 'text';
  if (embedType.startsWith('app.bsky.embed.images')) return 'image';
  if (embedType.startsWith('app.bsky.embed.video')) return 'video';
  return 'text';
}

/**
 * The account's own recent posts, for `get_post_context` and
 * `fetch_platform_posts`: `app.bsky.feed.getAuthorFeed` with
 * `posts_no_replies`, on the public AppView. Reposts of other people's posts
 * are skipped; they are not the account's voice.
 */
export async function fetchHistoricalPosts(
  account: SocialAccount,
  options?: { maxPosts?: number; sinceDate?: Date },
): Promise<PlatformPost[]> {
  const maxPosts = options?.maxPosts || 50;
  const posts: PlatformPost[] = [];
  let cursor: string | undefined;

  while (posts.length < maxPosts) {
    const page = await xrpc<{ feed?: FeedItem[]; cursor?: string }>(BLUESKY_PUBLIC_APPVIEW, 'app.bsky.feed.getAuthorFeed', {
      params: {
        actor: account.accountId,
        filter: 'posts_no_replies',
        limit: String(Math.min(100, maxPosts - posts.length)),
        cursor,
      },
    });
    const feed = page.feed ?? [];

    for (const item of feed) {
      if (item.reason) continue; // a repost
      if (item.post.author?.did && item.post.author.did !== account.accountId) continue;
      const text = item.post.record?.text || '';
      if (!text.trim()) continue;
      const publishedAt = new Date(item.post.record?.createdAt || item.post.indexedAt || Date.now());
      if (options?.sinceDate && publishedAt < options.sinceDate) return posts;

      posts.push({
        id: '',
        workspaceId: account.workspaceId,
        socialAccountId: account.id,
        platform: 'bluesky',
        platformPostId: encodePostId({ uri: item.post.uri, cid: item.post.cid }),
        text,
        mediaType: mediaTypeOf(item.post.embed?.$type),
        engagementMetrics: {
          likes: item.post.likeCount ?? 0,
          comments: item.post.replyCount ?? 0,
          shares: (item.post.repostCount ?? 0) + (item.post.quoteCount ?? 0),
        },
        publishedAt,
        fetchedAt: new Date(),
        permalink: postWebUrl(item.post.author?.handle || account.accountHandle, item.post.uri) ?? undefined,
        // Images only: a video's view is an HLS playlist, not a file.
        mediaUrls: mediaUrlsOf((item.post.embed?.images ?? item.post.embed?.media?.images ?? []).map((i) => i.fullsize)),
        ...previewOf(blueskyPreview(item.post.embed)),
      });
      if (posts.length >= maxPosts) break;
    }

    cursor = page.cursor;
    if (!cursor || feed.length === 0) break;
  }

  return posts;
}
