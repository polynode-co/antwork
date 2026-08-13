import type { SocialAccount } from '@/types/database';
import { isXTokenExpired, refreshXToken } from './token';

export async function deleteFromX(
  account: SocialAccount,
  platformPostId: string
): Promise<void> {
  if (isXTokenExpired(account) && account.refreshToken) {
    try {
      await refreshXToken(account);
    } catch (error) {
      // error-reporting: log-only — the 401 handler on the call below performs
      // the real refresh and marks the account for reconnection
      console.warn('X token refresh failed, attempting delete with current token:', error);
    }
  }

  if (!account.accessToken) {
    throw new Error(`No X access token found for account: ${account.accountName}`);
  }

  const url = `https://api.twitter.com/2/tweets/${encodeURIComponent(platformPostId)}`;

  const response = await fetch(url, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${account.accessToken}`,
    },
  });

  if (response.status === 404) {
    console.log(`X tweet ${platformPostId} already removed (404)`);
    return;
  }

  if (!response.ok) {
    // error-reporting: log-only — reads the error body only so it can go in
    // the message below; an unreadable body degrades that message, nothing more.
    const errorText = await response.text().catch(() => '');
    throw new Error(`X delete failed (${response.status}): ${errorText || response.statusText}`);
  }

  // error-reporting: log-only — the body of a non-OK response may not be JSON; the
  // empty object feeds the message fallback below
  const data = await response.json().catch(() => ({}));
  if (data?.data && data.data.deleted === false) {
    throw new Error(`X delete returned deleted=false for tweet ${platformPostId}`);
  }
}
