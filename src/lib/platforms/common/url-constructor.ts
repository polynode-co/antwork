import type { SocialAccount } from '@/types/database';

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
      // Instagram URL format: https://www.instagram.com/p/{shortcode}/
      // postId from Instagram API is usually the shortcode already
      // If it's an ID, we might need to convert it, but typically it's the shortcode
      return `https://www.instagram.com/p/${postId}/`;
    
    case 'tiktok':
      // TikTok URL format: https://www.tiktok.com/@username/video/{videoId}
      // Don't construct URL if postId is a publishId (v_pub_file~v2-1.xxx format)
      // This indicates a private post - TikTok API doesn't provide video ID for private posts
      if (postId.startsWith('v_pub_file~v2-1.')) {
        return undefined; // Private post, no URL available
      }
      if (account.accountHandle) {
        const username = account.accountHandle.replace('@', '');
        return `https://www.tiktok.com/@${username}/video/${postId}`;
      }
      return undefined;
    
    case 'pinterest':
      // Pinterest URL format: https://www.pinterest.com/pin/{pinId}
      return `https://www.pinterest.com/pin/${postId}`;
    
    default:
      return undefined;
  }
}

