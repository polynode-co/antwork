import type { SocialAccount, PlatformPost } from '@/types/database';
import { refreshThreadsToken, isThreadsTokenExpired } from './token';
import { sleep } from '@/lib/utils';
import { graphMediaPreview, mediaUrlsOf } from '@/lib/platforms/common/platform-post-media';


export async function fetchHistoricalPosts(
  account: SocialAccount,
  options?: { maxPosts?: number; sinceDate?: Date }
): Promise<PlatformPost[]> {
  const maxPosts = options?.maxPosts || 50;

  let accessToken = account.accessToken!;
  if (isThreadsTokenExpired(account)) {
    accessToken = await refreshThreadsToken(account);
  }

  const posts: PlatformPost[] = [];
  let afterCursor: string | undefined;

  while (posts.length < maxPosts) {
    const params = new URLSearchParams({
      fields: 'id,text,timestamp,media_type,permalink,media_url,thumbnail_url,children{media_url,thumbnail_url,media_type}',
      limit: String(Math.min(50, maxPosts - posts.length)),
      access_token: accessToken,
    });
    if (afterCursor) params.set('after', afterCursor);

    const url = `https://graph.threads.net/v1.0/${account.accountId}/threads?${params}`;
    const res = await fetch(url);

    if (res.status === 429) {
      await sleep(60000);
      continue;
    }

    if (!res.ok) {
      console.error(`[Threads Fetcher] Error ${res.status}:`, await res.text());
      break;
    }

    const data = await res.json();
    const items = data.data || [];

    for (const item of items) {
      const text = item.text || '';
      if (!text.trim()) continue;

      const mediaTypeMap: Record<string, PlatformPost['mediaType']> = {
        TEXT_POST: 'text',
        IMAGE: 'image',
        VIDEO: 'video',
        CAROUSEL_ALBUM: 'carousel',
      };

      posts.push({
        id: '',
        workspaceId: account.workspaceId,
        socialAccountId: account.id,
        platform: 'threads',
        platformPostId: item.id,
        text,
        mediaType: mediaTypeMap[item.media_type] || 'text',
        publishedAt: new Date(item.timestamp),
        fetchedAt: new Date(),
        permalink: item.permalink,
        mediaUrls: mediaUrlsOf(
          item.children?.data?.length ? item.children.data.map((c: { media_url?: string }) => c.media_url) : [item.media_url]
        ),
        ...graphMediaPreview(item),
      });

      if (posts.length >= maxPosts) break;
    }

    afterCursor = data.paging?.cursors?.after;
    if (!afterCursor || items.length === 0) break;
    await sleep(500);
  }

  console.log(`[Threads Fetcher] Fetched ${posts.length} posts for @${account.accountHandle}`);
  return posts;
}
