import type { SocialAccount } from '@/types/database';
import { asCount, followersFromStatus, measuredFollowers, unavailableFollowers, type FollowerReading } from '../common/followers';
import { MastodonApiError, verifyCredentials } from './api';

/** `GET /api/v1/accounts/verify_credentials` → `followers_count`. */
export async function fetchMastodonFollowers(account: SocialAccount): Promise<FollowerReading> {
  if (!account.instanceUrl || !account.accessToken) return unavailableFollowers('unreadable', 'token_expired');
  try {
    const me = await verifyCredentials(account.instanceUrl, account.accessToken);
    const count = asCount(me.followers_count);
    return count === null ? unavailableFollowers('unreadable', 'platform_error') : measuredFollowers(count);
  } catch (error) {
    // error-reporting: log-only — a refused read is a reading state, not a
    // defect; network failures rethrow to the registry
    if (error instanceof MastodonApiError) return followersFromStatus(error.status);
    throw error;
  }
}
