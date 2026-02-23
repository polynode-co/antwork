import type { SocialAccount, PlatformPost } from '@/types/database';
import { refreshPinterestToken, getPinterestApiBaseUrl } from './token';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function fetchHistoricalPosts(
  account: SocialAccount,
  options?: { maxPosts?: number; sinceDate?: Date }
): Promise<PlatformPost[]> {
  const maxPosts = options?.maxPosts || 50;

  // Refresh token if expired
  let accessToken = account.accessToken!;
  if (account.expiresAt && new Date(account.expiresAt) <= new Date()) {
    accessToken = await refreshPinterestToken(account);
  }

  const baseUrl = getPinterestApiBaseUrl();
  const posts: PlatformPost[] = [];
  let bookmark: string | undefined;

  while (posts.length < maxPosts) {
    const params = new URLSearchParams({
      page_size: String(Math.min(25, maxPosts - posts.length)),
      pin_metrics: 'false',
    });
    if (bookmark) params.set('bookmark', bookmark);

    const url = `${baseUrl}/v5/pins?${params}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (res.status === 429) {
      await sleep(60000);
      continue;
    }

    if (!res.ok) {
      console.error(`[Pinterest Fetcher] Error ${res.status}:`, await res.text());
      break;
    }

    const data = await res.json();
    const items = data.items || [];

    for (const pin of items) {
      const title = pin.title || '';
      const description = pin.description || '';
      const text = [title, description].filter(Boolean).join('\n\n').trim();
      if (!text) continue;

      posts.push({
        id: '',
        workspaceId: account.workspaceId,
        socialAccountId: account.id,
        platform: 'pinterest',
        platformPostId: pin.id,
        text,
        mediaType: 'image',
        publishedAt: new Date(pin.created_at || Date.now()),
        fetchedAt: new Date(),
        permalink: pin.link || `https://www.pinterest.com/pin/${pin.id}/`,
      });

      if (posts.length >= maxPosts) break;
    }

    bookmark = data.bookmark;
    if (!bookmark || items.length === 0) break;
    await sleep(500);
  }

  console.log(`[Pinterest Fetcher] Fetched ${posts.length} pins for ${account.accountName}`);
  return posts;
}
