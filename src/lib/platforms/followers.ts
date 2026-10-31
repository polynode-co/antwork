import type { SocialAccount } from '@/types/database';
import { tiktokAnalyticsRequestedFor } from '@/lib/socials/tiktok-scopes';
import { unavailableFollowers, type FollowerReading } from './common/followers';
import { fetchBlueskyFollowers } from './bluesky/followers';
import { fetchMastodonFollowers } from './mastodon/followers';
import { fetchFacebookFollowers } from './facebook/followers';
import { fetchInstagramFollowers } from './instagram/followers';
import { fetchLinkedInOrgFollowers } from './linkedin/followers';
import { fetchPinterestFollowers } from './pinterest/followers';
import { fetchTelegramFollowers } from './telegram/followers';
import { fetchThreadsFollowers } from './threads/followers';
import { fetchTikTokFollowers } from './tiktok/followers';
import { fetchXFollowers } from './x/followers';
import { fetchYouTubeFollowers } from './youtube/followers';

/**
 * Follower count per platform, one fetcher each.
 *
 *   instagram  IG User `followers_count`
 *   facebook   Page `followers_count`
 *   threads    `threads_insights?metric=followers_count` (`threads_manage_insights`)
 *   x          `/2/users/me` public_metrics (billed per read, once a day)
 *   youtube    channel `subscriberCount` (rounded; may be hidden)
 *   pinterest  `/v5/user_account` `follower_count`
 *   bluesky    `app.bsky.actor.getProfile` `followersCount` (public AppView)
 *   mastodon   `verify_credentials` `followers_count` (the account's server)
 *   telegram   `getChatMemberCount` on the channel, by Antwork's bot
 *   google_business  none: a location has no followers in the API
 *   linkedin   pages: `networkSizes`; profiles: not read (scope we lack)
 *   tiktok     `/v2/user/info/` `follower_count` (`user.info.stats`:
 *              only accounts whose owner is asked for it)
 *
 * A platform without a fetcher (`null`) has its reason in
 * `staticFollowerReading`, which costs no request.
 */
type FollowerFetcher = (account: SocialAccount) => Promise<FollowerReading>;

export const FOLLOWER_FETCHERS: Record<SocialAccount['platform'], FollowerFetcher | null> = {
  instagram: fetchInstagramFollowers,
  facebook: fetchFacebookFollowers,
  threads: fetchThreadsFollowers,
  x: fetchXFollowers,
  youtube: fetchYouTubeFollowers,
  pinterest: fetchPinterestFollowers,
  linkedin: fetchLinkedInOrgFollowers,
  tiktok: fetchTikTokFollowers,
  bluesky: fetchBlueskyFollowers,
  // A webhook posts into a channel; it has no audience of its own to count.
  discord: null,
  mastodon: fetchMastodonFollowers,
  telegram: fetchTelegramFollowers,
  // A Business Profile location has no followers in the API; people find it
  // in Search and Maps rather than subscribing to it.
  google_business: null,
};

/**
 * The reading an account gets without asking the platform, when the answer is
 * a property of the platform or of the scopes we request. `null` means: ask.
 */
export function staticFollowerReading(
  account: Pick<SocialAccount, 'platform' | 'accountType'> & { ownerId?: string },
): FollowerReading | null {
  // `user.info.stats` is asked only of the owners in `tiktok-scopes.ts`; any
  // other TikTok token cannot hold it.
  if (account.platform === 'tiktok' && !tiktokAnalyticsRequestedFor(account.ownerId)) {
    return unavailableFollowers('unsupported', 'requires_scope');
  }
  // `memberFollowersCount` needs r_member_profileAnalytics; see linkedin/followers.ts.
  if (account.platform === 'linkedin' && account.accountType !== 'organization') {
    return unavailableFollowers('unsupported', 'requires_scope');
  }
  if (!FOLLOWER_FETCHERS[account.platform]) return unavailableFollowers('unsupported', 'requires_scope');
  return null;
}

/** One account's follower count today. Never throws. */
export async function readFollowers(account: SocialAccount): Promise<FollowerReading> {
  const fixed = staticFollowerReading(account);
  if (fixed) return fixed;
  const fetcher = FOLLOWER_FETCHERS[account.platform];
  if (!fetcher) return unavailableFollowers('unsupported', 'requires_scope');
  try {
    return await fetcher(account);
  } catch (error) {
    // error-reporting: log-only — a network error or timeout against a
    // platform; the snapshot records `unreadable` and tomorrow reads again
    console.warn(`[followers] ${account.platform} read failed for ${account.id}:`, error);
    return unavailableFollowers('unreadable', 'platform_error');
  }
}
