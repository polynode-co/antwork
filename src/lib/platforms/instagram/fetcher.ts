import type { SocialAccount, PlatformPost } from '@/types/database';
import { refreshInstagramToken, isInstagramTokenExpired } from './token';
import { sleep } from '@/lib/utils';
import { instagramGraphHost } from './graph-host';
import { graphMediaPreview, mediaUrlsOf } from '@/lib/platforms/common/platform-post-media';
import { PlatformReadError } from '@/lib/platforms/common/platform-read-error';

/**
 * How long one read may spend asking Instagram for pages. Posts with no
 * caption are left out, so a feed full of them takes many pages to fill
 * `maxPosts`; past this the posts so far come back with the cursor to go on
 * from. Under `ACCOUNT_READ_TIMEOUT_MS`, which gives up on the whole account.
 */
const READ_BUDGET_MS = 15_000;
/** How long one page may take before it is asked again with `SMALL_PAGE` posts. */
const PAGE_TIMEOUT_MS = 8_000;
const SMALL_PAGE = 5;

export async function fetchHistoricalPosts(
  account: SocialAccount,
  options?: { maxPosts?: number; sinceDate?: Date }
): Promise<PlatformPost[]> {
  return (await fetchPostsPage(account, { maxPosts: options?.maxPosts })).posts;
}

/**
 * Up to `maxPosts` of the account's posts, newest first, starting after
 * `cursor` (the Graph API's `after` cursor from a previous page).
 * `nextCursor` is set only when Instagram says there are older posts
 * (`paging.next`), so the last page has none.
 *
 * A slow or throttled Instagram ends the read early (`READ_BUDGET_MS`): fewer
 * posts, with the `nextCursor` of the page not read. When not even one page
 * was read it throws a `PlatformReadError`, never an empty list.
 */
export async function fetchPostsPage(
  account: SocialAccount,
  options?: { maxPosts?: number; cursor?: string }
): Promise<{ posts: PlatformPost[]; nextCursor?: string }> {
  const maxPosts = options?.maxPosts || 50;
  const deadline = Date.now() + READ_BUDGET_MS;

  // Refresh token if needed
  let accessToken = account.accessToken!;
  if (isInstagramTokenExpired(account)) {
    accessToken = await refreshInstagramToken(account);
  }

  // Use the right API host based on login type
  const apiHost = instagramGraphHost(account);

  const posts: PlatformPost[] = [];
  let afterCursor: string | undefined = options?.cursor || undefined;
  let nextCursor: string | undefined;
  let pageSize = 50;
  let pagesRead = 0;

  // Instagram stopped answering: `nextCursor` already names the page to go on
  // from, unless no page was read at all.
  const stopEarly = (status: number, detail: string) => {
    if (!pagesRead) throw new PlatformReadError('instagram', status, detail);
    console.warn(`[Instagram Fetcher] Stopped after ${pagesRead} pages: ${detail}`);
  };

  while (posts.length < maxPosts) {
    const timeLeft = deadline - Date.now();
    if (timeLeft <= 0) {
      stopEarly(504, 'no answer in time');
      break;
    }
    const params = new URLSearchParams({
      fields: 'id,caption,timestamp,media_type,permalink,like_count,comments_count,media_url,thumbnail_url,children{media_url,thumbnail_url,media_type}',
      limit: String(Math.min(pageSize, maxPosts - posts.length)),
      access_token: accessToken,
    });
    if (afterCursor) params.set('after', afterCursor);

    const url = `${apiHost}/v21.0/${account.accountId}/media?${params}`;
    let res: Response;
    let body: string;
    try {
      res = await fetch(url, { signal: AbortSignal.timeout(Math.min(PAGE_TIMEOUT_MS, timeLeft)) });
      body = await res.text();
    } catch (error) {
      // error-reporting: log-only — a page that took too long is asked again
      // smaller while time is left; anything else is rethrown for the caller.
      if ((error as { name?: unknown } | null)?.name !== 'TimeoutError') throw error;
      pageSize = SMALL_PAGE;
      continue;
    }

    if (res.status === 429) {
      stopEarly(429, 'rate limited');
      break;
    }

    if (!res.ok) {
      console.error(`[Instagram Fetcher] Error ${res.status}:`, body);
      // A later page failed: the posts so far come back, and the page that
      // failed is where the next read starts.
      nextCursor = posts.length ? afterCursor : undefined;
      break;
    }

    const data = JSON.parse(body);
    const items = data.data || [];
    pagesRead++;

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
        ...graphMediaPreview(item),
      });

      // A page asks for no more than are still wanted, so this stops on its
      // last item and the page's `after` cursor loses nothing.
      if (posts.length >= maxPosts) break;
    }

    afterCursor = data.paging?.cursors?.after;
    // Older posts exist only while Instagram links a next page.
    nextCursor = items.length && data.paging?.next ? afterCursor : undefined;
    if (!nextCursor || posts.length >= maxPosts) break;
    await sleep(500);
  }

  console.log(`[Instagram Fetcher] Fetched ${posts.length} posts for @${account.accountHandle}`);
  return { posts, ...(nextCursor ? { nextCursor } : {}) };
}
