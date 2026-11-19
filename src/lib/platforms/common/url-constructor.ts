import type { SocialAccount } from '@/types/database';
import { tiktokVideoUrl } from '../tiktok/post-url';
import { decodePostId, postWebUrl } from '../bluesky/post-uri';
import { messageUrl } from '../discord/api';
import { telegramPostUrl } from '../telegram/api';
import { slackMessageUrl } from '../slack/api';
import { slackLegacyChannelId } from '../slack/channels';

/**
 * Construct platform-specific URLs from post IDs and account information
 */
export function constructPlatformUrl(
  platform: string,
  postId: string,
  account: SocialAccount,
): string | undefined {
  switch (platform) {
    case 'x':
    case 'twitter':
      // X/Twitter URL format: https://x.com/username/status/tweetId
      // We need the username from account
      if (account.accountHandle) {
        const username = account.accountHandle.replace('@', '');
        return `https://x.com/${username}/status/${postId}`;
      }
      return `https://x.com/i/web/status/${postId}`;
    
    case 'linkedin':
      // LinkedIn URL format: https://www.linkedin.com/feed/update/{postId}
      return `https://www.linkedin.com/feed/update/${postId}`;
    
    case 'facebook':
      // Facebook URL format: https://www.facebook.com/{pageId}/posts/{postId}
      if (account.facebookPageId) {
        return `https://www.facebook.com/${account.facebookPageId}/posts/${postId}`;
      }
      // Fallback: use account ID
      return `https://www.facebook.com/${account.accountId}/posts/${postId}`;
    
    case 'threads':
      // Threads URL format: https://www.threads.com/@username/post/{shortcode}
      // Threads uses Instagram username, so check accountHandle first, then fallback to accountName
      // postId can be either a numeric ID or shortcode - shortcode is preferred for URLs
      const threadsUsername = account.accountHandle?.replace('@', '') || account.accountName?.replace('@', '');
      if (threadsUsername) {
        return `https://www.threads.com/@${threadsUsername}/post/${postId}`;
      }
      // Last resort: try to extract from accountId if it's a username
      return `https://www.threads.com/post/${postId}`;
    
    case 'youtube':
      // `watch?v=` rather than `shorts/`, because it is right for both.
      //
      // YouTube serves a Short perfectly well from its watch URL, but a
      // long-form video at `/shorts/{id}` is simply the wrong page. This was
      // hardcoded to the Shorts form while Shorts was all we published, and it
      // also disagreed with `youtube/fetcher.ts`, which has always written
      // `watch?v=` — so the same video had two different permalinks depending
      // on which side of the app produced it.
      return `https://www.youtube.com/watch?v=${postId}`;
    
    case 'instagram':
      // https://www.instagram.com/p/{shortcode}/. The Graph API's media id is
      // numeric and is not the shortcode, so it makes a dead link: the
      // publisher stores the API's `permalink` instead.
      if (/^\d+$/.test(postId)) return undefined;
      return `https://www.instagram.com/p/${postId}/`;
    
    case 'tiktok':
      // https://www.tiktok.com/@/video/{videoId}, no username needed. A publish
      // id (`v_pub_…`) is not a video id and makes no URL; see tiktok/post-url.
      return tiktokVideoUrl(postId) ?? undefined;

    case 'pinterest':
      // Pinterest URL format: https://www.pinterest.com/pin/{pinId}
      return `https://www.pinterest.com/pin/${postId}`;

    case 'bluesky':
      // https://bsky.app/profile/{handle}/post/{rkey}. The stored id is
      // `<at-uri>|<cid>`; the rkey is the uri's last segment.
      return postWebUrl(account.accountHandle, decodePostId(postId).uri) ?? undefined;

    case 'discord':
      // https://discord.com/channels/{guild}/{channel}/{message}, from the ids
      // the connect route read off the webhook.
      return messageUrl(account.discordGuildId, account.discordChannelId, postId) ?? undefined;
    case 'mastodon': {
      // https://{server}/@{name}/{statusId}. The publisher stores the status's
      // own `url`; this is the fallback for a post that has only its id.
      if (!account.instanceUrl) return undefined;
      const name = (account.accountHandle || '').replace(/^@/, '').split('@')[0];
      return name ? `${account.instanceUrl}/@${name}/${postId}` : undefined;
    }

    case 'telegram':
      // https://t.me/{username}/{messageId}, or t.me/c/… for a private channel.
      return telegramPostUrl(account, postId);

    case 'google_business':
      // The publisher stores Google's own `searchUrl`; a post name alone
      // (`accounts/…/localPosts/…`) has no public URL to build.
      return undefined;

    case 'slack':
      // https://{team}.slack.com/archives/{channel}/p{ts without the dot}.
      // The publisher stores `chat.getPermalink`'s answer; this is the fallback.
      return slackMessageUrl(account, postId, slackLegacyChannelId(account)) ?? undefined;
    
    default:
      return undefined;
  }
}

