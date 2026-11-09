import type { SocialAccount, PlatformPost } from '@/types/database';
import { refreshInstagramToken, isInstagramTokenExpired } from './token';
import { sleep } from '@/lib/utils';
import { instagramGraphHost } from './graph-host';
import { mediaUrlsOf } from '@/lib/platforms/common/platform-post-media';


export async function fetchHistoricalPosts(
  account: SocialAccount,
  options?: { maxPosts?: number; sinceDate?: Date }
): Promise<PlatformPost[]> {
  const maxPosts = options?.maxPosts || 50;

  // Refresh token if needed
  let accessToken = account.accessToken!;
  if (isInstagramTokenExpired(account)) {
    accessToken = await refreshInstagramToken(account);
  }

  // Use the right API host based on login type
  const apiHost = instagramGraphHost(account);

  const posts: PlatformPost[] = [];
  let afterCursor: string | undefined;

  while (posts.length < maxPosts) {
    const params = new URLSearchParams({
      fields: 'id,caption,timestamp,media_type,permalink,like_count,comments_count,media_url,children{media_url}',
      limit: String(Math.min(50, maxPosts - posts.length)),
      access_token: accessToken,
    });
    if (afterCursor) params.set('after', afterCursor);

    const url = `${apiHost}/v21.0/${account.accountId}/media?${params}`;
    const res = await fetch(url);

    if (res.status === 429) {
      await sleep(60000);
      continue;
    }

    if (!res.ok) {
      console.error(`[Instagram Fetcher] Error ${res.status}:`, await res.text());
      break;
    }

    const data = await res.json();
    const items = data.data || [];

    for (const item of items) {
      const caption = item.caption || '';
      if (!caption.trim()) continue;

      const mediaTypeMap: Record<string, PlatformPost['mediaType']> = {
        IMAGE: 'image',
        VIDEO: 'video',
        CAROUSEL_ALBUM: 'carousel',
        REEL: 'reel',
      };

      posts.push({
        id: '',
        workspaceId: account.workspaceId,
        socialAccountId: account.id,
        platform: 'instagram',
        platformPostId: item.id,
        text: caption,
        mediaType: mediaTypeMap[item.media_type] || 'image',
        engagementMetrics: {
          likes: item.like_count,
          comments: item.comments_count,
        },
        publishedAt: new Date(item.timestamp),
        fetchedAt: new Date(),
        permalink: item.permalink,
        // A carousel's own `media_url` is its first slide; its children are every slide.
        mediaUrls: mediaUrlsOf(
          item.children?.data?.length ? item.children.data.map((c: { media_url?: string }) => c.media_url) : [item.media_url]
        ),
      });

      if (posts.length >= maxPosts) break;
    }

    afterCursor = data.paging?.cursors?.after;
    if (!afterCursor || items.length === 0) break;
    await sleep(500);
  }

  console.log(`[Instagram Fetcher] Fetched ${posts.length} posts for @${account.accountHandle}`);
  return posts;
}
