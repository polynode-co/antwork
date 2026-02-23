import type { SocialAccount, PlatformPost } from '@/types/database';
import { refreshXToken, isXTokenExpired } from './token';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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
      max_results: String(Math.min(100, maxPosts - posts.length)),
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
      console.error(`[X Fetcher] Error ${res.status}:`, await res.text());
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
