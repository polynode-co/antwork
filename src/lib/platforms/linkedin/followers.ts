import type { SocialAccount } from '@/types/database';
import { LINKEDIN_API_VERSION } from '@/lib/platforms/linkedin/api-version';
import {
  asCount,
  followersFromStatus,
  getJsonWithRefresh,
  measuredFollowers,
  unavailableFollowers,
  type FollowerReading,
} from '../common/followers';
import { isTokenExpired } from '../common/token-utils';
import { refreshLinkedInToken } from './token';

/**
 * A LinkedIn Page's follower count, from the Organization Network Size API:
 *
 *   GET /rest/networkSizes/urn:li:organization:{id}?edgeType=COMPANY_FOLLOWED_BY_MEMBER
 *   → { firstDegreeSize: N }
 *
 * `COMPANY_FOLLOWED_BY_MEMBER` is the edge type from v202305 on (earlier
 * versions used `CompanyFollowedByMember`; the two are not interchangeable).
 * Covered by the org scopes we already request (`rw_organization_admin`).
 * https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/organization-lookup-api#retrieve-organization-follower-count
 * https://learn.microsoft.com/en-us/linkedin/marketing/community-management/organizations/follower-statistics
 *
 * Personal profiles are not read: their count (`memberFollowersCount`) needs
 * `r_member_profileAnalytics`, which the connect route does not request.
 * https://learn.microsoft.com/en-us/linkedin/marketing/community-management/members/follower-statistics
 * See `staticFollowerReading` in `../followers.ts`.
 */
export async function fetchLinkedInOrgFollowers(account: SocialAccount): Promise<FollowerReading> {
  if (isTokenExpired(account, 5) && account.refreshToken) {
    try {
      await refreshLinkedInToken(account);
    } catch (error) {
      // error-reporting: log-only — the read below fails on its own if the
      // token is dead, and the snapshot records it
      console.warn('[followers] LinkedIn token refresh failed:', error);
    }
  }
  if (!account.accessToken || !account.accountId) return unavailableFollowers('unreadable', 'token_expired');

  const urn = encodeURIComponent(`urn:li:organization:${account.accountId}`);
  const res = await getJsonWithRefresh(
    `https://api.linkedin.com/rest/networkSizes/${urn}?edgeType=COMPANY_FOLLOWED_BY_MEMBER`,
    account.accessToken,
    account.refreshToken ? () => refreshLinkedInToken(account) : null,
    { 'X-Restli-Protocol-Version': '2.0.0', 'LinkedIn-Version': LINKEDIN_API_VERSION },
  );
  if (!res.ok) return followersFromStatus(res.status);
  const count = asCount((res.data as { firstDegreeSize?: unknown }).firstDegreeSize);
  return count === null ? unavailableFollowers('unreadable', 'platform_error') : measuredFollowers(count);
}
