import type { SocialAccount, PlatformPost } from '@/types/database';
import { reportServerError } from '@/lib/server-error-reporting';

/**
 * Loaders for each platform's token refresher and post fetcher, shared by the
 * `fetchPlatformPosts` and Home's recent-posts import. Dynamic imports,
 * so a caller only pulls in the platform it is reading.
 */
export async function getRefreshFn(
  platform: string
): Promise<((account: SocialAccount) => Promise<string>) | undefined> {
  try {
    switch (platform) {
      case 'linkedin': {
        const mod = await import('@/lib/platforms/linkedin/token');
        return mod.refreshLinkedInToken;
      }
      case 'x': {
        const mod = await import('@/lib/platforms/x/token');
        return mod.refreshXToken;
      }
      case 'instagram': {
        const mod = await import('@/lib/platforms/instagram/token');
        return mod.refreshInstagramToken;
      }
      case 'facebook':
        // Facebook uses long-lived page tokens that don't need refresh
        return undefined;
      case 'threads': {
        const mod = await import('@/lib/platforms/threads/token');
        return mod.refreshThreadsToken;
      }
      case 'youtube': {
        const mod = await import('@/lib/platforms/youtube/token');
        return mod.refreshYouTubeToken;
      }
      case 'pinterest': {
        const mod = await import('@/lib/platforms/pinterest/token');
        return mod.refreshPinterestToken;
      }
      case 'bluesky': {
        const mod = await import('@/lib/platforms/bluesky/token');
        return mod.refreshBlueskyToken;
      }
      case 'mastodon':
        // Mastodon tokens do not expire and there is no refresh grant.
        return undefined;
      case 'tiktok': {
        const mod = await import('@/lib/platforms/tiktok/token');
        return mod.refreshTikTokToken;
      }
      case 'google_business': {
        const mod = await import('@/lib/platforms/google-business/token');
        return mod.refreshGoogleBusinessToken;
      }
      default:
        return undefined;
    }
  } catch {
    // error-reporting: log-only — an unresolvable platform yields undefined,
    // which the caller already branches on.
    return undefined;
  }
}

export type FetcherModule = {
  fetchHistoricalPosts: (
    account: SocialAccount,
    /** `includeCaptionless`: posts with no text too. Facebook only; the others ignore it. */
    options?: { maxPosts?: number; sinceDate?: Date; includeCaptionless?: boolean }
  ) => Promise<PlatformPost[]>;
  /**
   * One page of the account's posts, newest first, after the network's own
   * `cursor`, with the cursor of the next older page when there is one.
   * Only on the networks own-post reads page back through
   * (`PAGED_PLATFORMS` in fetch-platform-posts.ts).
   */
  fetchPostsPage?: (
    account: SocialAccount,
    options?: { maxPosts?: number; cursor?: string }
  ) => Promise<{ posts: PlatformPost[]; nextCursor?: string }>;
};

export async function getFetcher(platform: string): Promise<FetcherModule | null> {
  try {
    switch (platform) {
      case 'x': return await import('@/lib/platforms/x/fetcher');
      case 'linkedin': return await import('@/lib/platforms/linkedin/fetcher');
      case 'instagram': return await import('@/lib/platforms/instagram/fetcher');
      case 'facebook': return await import('@/lib/platforms/facebook/fetcher');
      case 'threads': return await import('@/lib/platforms/threads/fetcher');
      case 'youtube': return await import('@/lib/platforms/youtube/fetcher');
      case 'pinterest': return await import('@/lib/platforms/pinterest/fetcher');
      case 'bluesky': return await import('@/lib/platforms/bluesky/fetcher');
      case 'mastodon': return await import('@/lib/platforms/mastodon/fetcher');
      case 'tiktok': return await import('@/lib/platforms/tiktok/fetcher');
      default: return null;
    }
  } catch (error) {
    // Reported. An unsupported platform returns null from the `default:` branch
    // without throwing, so reaching this catch means a dynamic `import()` of one
    // of OUR modules failed — a bundling or deploy defect, not "this account
    // has no posts".
    await reportServerError(error, 'api.internal.load_platform_fetcher', {
      platform,
    });
    return null;
  }
}
