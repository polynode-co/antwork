import type { SocialAccount, PlatformPost } from '@/types/database';
import { refreshXToken, isXTokenExpired } from './token';
import { sleep } from '@/lib/utils';
import { PlatformReadError } from '@/lib/platforms/common/platform-read-error';


export async function fetchHistoricalPosts(
  account: SocialAccount,
  options?: { maxPosts?: number; sinceDate?: Date }
): Promise<PlatformPost[]> {
  const maxPosts = options?.maxPosts || 50;

  // Refresh token if needed
  let accessToken = account.accessToken!;
  if (isXTokenExpired(account)) {
    accessToken = await refreshXToken(account);
  }

  const posts: PlatformPost[] = [];
  let paginationToken: string | undefined;

  while (posts.length < maxPosts) {
    const params = new URLSearchParams({
      'tweet.fields': 'created_at,public_metrics,text,referenced_tweets',
      // X accepts 5-100 and answers 400 to anything below (e.g. max_posts=1
      // from get_post_context); extra posts are dropped by the loop's own cap.
      max_results: String(Math.min(100, Math.max(5, maxPosts - posts.length))),
    });
    if (paginationToken) params.set('pagination_token', paginationToken);
    if (options?.sinceDate) params.set('start_time', options.sinceDate.toISOString());

    const url = `https://api.x.com/2/users/${account.accountId}/tweets?${params}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (res.status === 429) {
      const retryAfter = parseInt(res.headers.get('retry-after') || '60', 10);
      await sleep(retryAfter * 1000);
      continue;
    }

    if (res.status === 401) {
      accessToken = await refreshXToken(account);
      continue;
    }

    if (!res.ok) {
      const detail = (await res.text()).slice(0, 300);
      // A first page that fails is a failed read, never "this account has no
      // posts": X can refuse reads for a while (a spend cap, an outage), and an
      // empty answer would be cached as the account's posts.
      if (posts.length === 0) throw new PlatformReadError('x', res.status, detail);
      // error-reporting: log-only — a later page failed; the posts already read are returned.
      console.warn(`[X Fetcher] page failed with ${res.status} after ${posts.length} posts:`, detail);
      break;
    }

    const data = await res.json();
    const tweets = data.data || [];

    for (const tweet of tweets) {
      // Skip retweets and replies to others
      const isRetweet = tweet.referenced_tweets?.some(
        (ref: { type: string }) => ref.type === 'retweeted'
      );
      if (isRetweet) continue;

      if (!tweet.text || tweet.text.trim().length === 0) continue;

      posts.push({
        id: '',
        workspaceId: account.workspaceId,
        socialAccountId: account.id,
        platform: 'x',
        platformPostId: tweet.id,
        text: tweet.text,
        mediaType: 'text',
        engagementMetrics: tweet.public_metrics
          ? {
              likes: tweet.public_metrics.like_count,
              comments: tweet.public_metrics.reply_count,
              shares: tweet.public_metrics.retweet_count,
              views: tweet.public_metrics.impression_count,
            }
          : undefined,
        publishedAt: new Date(tweet.created_at),
        fetchedAt: new Date(),
      });

      if (posts.length >= maxPosts) break;
    }

    paginationToken = data.meta?.next_token;
    if (!paginationToken || tweets.length === 0) break;
    await sleep(500);
  }

  console.log(`[X Fetcher] Fetched ${posts.length} posts for @${account.accountHandle}`);
  return posts;
}
