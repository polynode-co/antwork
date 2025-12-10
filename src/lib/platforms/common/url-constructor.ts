import type { SocialAccount } from '@/types/database';

/**
 * Construct platform-specific URLs from post IDs and account information
 */
export function constructPlatformUrl(
  platform: string,
  postId: string,
  account: SocialAccount,
  subreddit?: string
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
      // YouTube Shorts URL format: https://www.youtube.com/shorts/{videoId}
      return `https://www.youtube.com/shorts/${postId}`;
    
    case 'instagram':
      // Instagram URL format: https://www.instagram.com/p/{shortcode}/
      // postId from Instagram API is usually the shortcode already
      // If it's an ID, we might need to convert it, but typically it's the shortcode
      return `https://www.instagram.com/p/${postId}/`;
    
    case 'reddit':
      // Reddit URL format: https://www.reddit.com/r/{subreddit}/comments/{postId}/
      // Post ID format is usually like "t3_xxxxx" or just "xxxxx"
      const cleanPostId = postId.replace('t3_', '');
      // Use provided subreddit or fallback to account name or user profile
      const redditSubreddit = subreddit || (account.accountName ? `u_${account.accountName}` : 'user');
      return `https://www.reddit.com/r/${redditSubreddit}/comments/${cleanPostId}/`;
    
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

