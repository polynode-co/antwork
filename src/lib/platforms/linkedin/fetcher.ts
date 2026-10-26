import type { SocialAccount, PlatformPost } from '@/types/database';
import { LINKEDIN_API_VERSION } from '@/lib/platforms/linkedin/api-version';
import { refreshLinkedInToken } from './token';
import { sleep } from '@/lib/utils';


export async function fetchHistoricalPosts(
  account: SocialAccount,
  options?: { maxPosts?: number; sinceDate?: Date }
): Promise<PlatformPost[]> {
  const maxPosts = options?.maxPosts || 50;

  // r_member_social is closed by LinkedIn — only organization accounts can be fetched
  if (account.accountType !== 'organization') {
    console.log(`[LinkedIn Fetcher] Skipping personal account ${account.accountName} (r_member_social scope unavailable)`);
    return [];
  }

  // Refresh token
  let accessToken = account.accessToken!;
  if (account.expiresAt && new Date(account.expiresAt) <= new Date()) {
    accessToken = await refreshLinkedInToken(account);
  }

  const posts: PlatformPost[] = [];
  let start = 0;
  const count = 50;

  while (posts.length < maxPosts) {
    const authorUrn = `urn:li:organization:${account.accountId}`;
    const params = new URLSearchParams({
      q: 'author',
      author: authorUrn,
      count: String(Math.min(count, maxPosts - posts.length)),
      start: String(start),
      sortBy: 'LAST_MODIFIED',
    });

    const url = `https://api.linkedin.com/rest/posts?${params}`;
    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'LinkedIn-Version': LINKEDIN_API_VERSION,
        'X-Restli-Protocol-Version': '2.0.0',
        'X-RestLi-Method': 'FINDER',
      },
    });

    if (res.status === 429) {
      await sleep(60000);
      continue;
    }

    if (res.status === 401) {
      accessToken = await refreshLinkedInToken(account);
      continue;
    }

    if (!res.ok) {
      console.error(`[LinkedIn Fetcher] Error ${res.status}:`, await res.text());
      break;
    }

    const data = await res.json();
    const elements = data.elements || [];

    for (const post of elements) {
      // Skip reshares
      if (post.reshareContext) continue;

      const text = post.commentary || post.specificContent?.['com.linkedin.ugc.ShareContent']?.shareCommentary?.text || '';
      if (!text || text.trim().length === 0) continue;

      posts.push({
        id: '',
        workspaceId: account.workspaceId,
        socialAccountId: account.id,
        platform: 'linkedin',
        platformPostId: post.id || post.activity,
        text,
        mediaType: 'text',
        publishedAt: new Date(post.createdAt || post.lastModifiedAt || Date.now()),
        fetchedAt: new Date(),
      });

      if (posts.length >= maxPosts) break;
    }

    if (elements.length < count || posts.length >= maxPosts) break;
    start += count;
    await sleep(500);
  }

  console.log(`[LinkedIn Fetcher] Fetched ${posts.length} posts for ${account.accountName}`);
  return posts;
}
