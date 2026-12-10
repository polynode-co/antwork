import type { SocialAccount, PlatformPost } from '@/types/database';
import { sleep } from '@/lib/utils';
import { firstHttpsUrl, mediaUrlsOf, previewOf } from '@/lib/platforms/common/platform-post-media';
import { facebookRevokedTokenReason, markFacebookTokenRevoked } from './token-revoked';

type Attachment = { media?: { source?: string; image?: { src?: string } }; subattachments?: { data?: Attachment[] } };

/** A video's file, else the image, for each attachment and album photo. */
function attachmentFiles(attachments: Attachment[] | undefined): unknown[] {
  return (attachments ?? []).flatMap((a) =>
    a.subattachments?.data?.length ? attachmentFiles(a.subattachments.data) : [a.media?.source ?? a.media?.image?.src]
  );
}

/** The image Facebook shows for each attachment and album photo: a video's too. */
function attachmentImages(attachments: Attachment[] | undefined): unknown[] {
  return (attachments ?? []).flatMap((a) =>
    a.subattachments?.data?.length ? attachmentImages(a.subattachments.data) : [a.media?.image?.src]
  );
}


export async function fetchHistoricalPosts(
  account: SocialAccount,
  options?: { maxPosts?: number; sinceDate?: Date }
): Promise<PlatformPost[]> {
  const maxPosts = options?.maxPosts || 50;

  // Facebook uses long-lived page access tokens (no refresh needed)
  const accessToken = account.accessToken;
  if (!accessToken) {
    console.error(`[Facebook Fetcher] No access token for ${account.accountName}`);
    return [];
  }

  const posts: PlatformPost[] = [];
  let afterCursor: string | undefined;

  while (posts.length < maxPosts) {
    const params = new URLSearchParams({
      fields: 'id,message,created_time,permalink_url,shares,attachments{media,subattachments}',
      limit: String(Math.min(50, maxPosts - posts.length)),
      access_token: accessToken,
    });
    if (afterCursor) params.set('after', afterCursor);
    if (options?.sinceDate) params.set('since', String(Math.floor(options.sinceDate.getTime() / 1000)));

    const url = `https://graph.facebook.com/v21.0/${account.accountId}/published_posts?${params}`;
    const res = await fetch(url);

    if (res.status === 429) {
      await sleep(60000);
      continue;
    }

    if (!res.ok) {
      const body = await res.text();
      console.error(`[Facebook Fetcher] Error ${res.status}:`, body);
      // A token Facebook revoked fails every later publish on the Page too, so
      // the account is marked for reconnect now rather than at the first
      // failed post.
      const revoked = facebookRevokedTokenReason(body);
      if (revoked) await markFacebookTokenRevoked(account, revoked);
      break;
    }

    const data = await res.json();
    const items = data.data || [];

    for (const item of items) {
      const message = item.message || '';
      if (!message.trim()) continue;

      posts.push({
        id: '',
        workspaceId: account.workspaceId,
        socialAccountId: account.id,
        platform: 'facebook',
        platformPostId: item.id,
        text: message,
        mediaType: 'text',
        engagementMetrics: {
          shares: item.shares?.count,
        },
        publishedAt: new Date(item.created_time),
        fetchedAt: new Date(),
        permalink: item.permalink_url,
        mediaUrls: mediaUrlsOf(attachmentFiles(item.attachments?.data)),
        ...previewOf(firstHttpsUrl(attachmentImages(item.attachments?.data))),
      });

      if (posts.length >= maxPosts) break;
    }

    afterCursor = data.paging?.cursors?.after;
    if (!afterCursor || items.length === 0) break;
    await sleep(500);
  }

  console.log(`[Facebook Fetcher] Fetched ${posts.length} posts for ${account.accountName}`);
  return posts;
}
