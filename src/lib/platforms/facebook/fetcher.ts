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


/**
 * The Page's posts, newest first. A post with no caption is left out, as it
 * has no text to learn from, unless `includeCaptionless`: then it is returned
 * too and does not count towards `maxPosts`, so the read reaches as far back
 * either way.
 */
export async function fetchHistoricalPosts(
  account: SocialAccount,
  options?: { maxPosts?: number; sinceDate?: Date; includeCaptionless?: boolean }
): Promise<PlatformPost[]> {
  const maxPosts = options?.maxPosts || 50;

  // Facebook uses long-lived page access tokens (no refresh needed)
  const accessToken = account.accessToken;
  if (!accessToken) {
    console.error(`[Facebook Fetcher] No access token for ${account.accountName}`);
    return [];
  }

  const posts: PlatformPost[] = [];
  let captioned = 0;
  let afterCursor: string | undefined;

  while (captioned < maxPosts) {
    const params = new URLSearchParams({
      fields: 'id,message,created_time,permalink_url,shares,attachments{media,subattachments}',
      limit: String(Math.min(50, maxPosts - captioned)),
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
      if (message.trim()) captioned++;
      else if (!options?.includeCaptionless) continue;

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

      if (captioned >= maxPosts) break;
    }

    afterCursor = data.paging?.cursors?.after;
    if (!afterCursor || items.length === 0) break;
    await sleep(500);
  }

  console.log(`[Facebook Fetcher] Fetched ${posts.length} posts for ${account.accountName}`);
  return posts;
}
