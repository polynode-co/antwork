import type { SocialAccount, PlatformPost } from '@/types/database';
import { refreshPinterestToken, getPinterestApiBaseUrl } from './token';
import { sleep } from '@/lib/utils';
import { firstHttpsUrl, mediaUrlsOf, previewOf } from '@/lib/platforms/common/platform-post-media';

type PinMedia = {
  images?: Record<string, { url?: string; width?: number }>;
  video_url?: string;
  cover_image_url?: string;
  items?: PinMedia[];
};

/**
 * A pin's preview image: a video pin's cover, else the smallest of its image
 * sizes at least 400 wide (the largest when none is); a carousel's first item.
 */
export function pinPreview(media: PinMedia | undefined): string | undefined {
  if (!media) return undefined;
  if (media.items?.length) return pinPreview(media.items[0]);
  const sizes = Object.values(media.images ?? {}).sort((a, b) => (a.width ?? 0) - (b.width ?? 0));
  const image = sizes.find((s) => (s.width ?? 0) >= 400) ?? sizes[sizes.length - 1];
  return firstHttpsUrl([media.cover_image_url, image?.url]);
}

/** A video pin's file, else the largest image, for the pin and each carousel item. */
function pinFiles(media: PinMedia | undefined): unknown[] {
  if (!media) return [];
  if (media.items?.length) return media.items.flatMap(pinFiles);
  if (media.video_url) return [media.video_url];
  const images = Object.values(media.images ?? {}).sort((a, b) => (b.width ?? 0) - (a.width ?? 0));
  return [images[0]?.url];
}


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
        mediaUrls: mediaUrlsOf(pinFiles(pin.media)),
        ...previewOf(pinPreview(pin.media)),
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
