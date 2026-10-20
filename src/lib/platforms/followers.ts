import type { SocialAccount } from '@/types/database';
import { unavailableFollowers, type FollowerReading } from './common/followers';
import { fetchFacebookFollowers } from './facebook/followers';
import { fetchInstagramFollowers } from './instagram/followers';
import { fetchLinkedInOrgFollowers } from './linkedin/followers';
import { fetchPinterestFollowers } from './pinterest/followers';
import { fetchThreadsFollowers } from './threads/followers';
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
 *   linkedin   pages: `networkSizes`; profiles: not read (scope we lack)
 *   tiktok     not read yet (scope we lack)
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
  // TikTok's count is `follower_count` on `/v2/user/info/`, behind the
  // `user.info.stats` scope, which connect does not request yet. When it does,
  // put a `fetchTikTokFollowers` here and drop the tiktok case below.
  tiktok: null,
};

/**
 * The reading an account gets without asking the platform, when the answer is
 * a property of the platform or of the scopes we request. `null` means: ask.
 */
export function staticFollowerReading(account: Pick<SocialAccount, 'platform' | 'accountType'>): FollowerReading | null {
  if (account.platform === 'tiktok') return unavailableFollowers('unsupported', 'requires_scope');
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
