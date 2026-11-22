import type { SocialAccount } from '@/types/database';
import { ensureValidToken } from '../common/token-utils';
import { isPinterestAppAccessRefused } from '../common/error-parser';
import { refreshPinterestToken, getPinterestApiBaseUrl } from './token';

/**
 * Change a live pin's description, which is where the publisher put the post
 * text: `PATCH /v5/pins/{pin_id}` (pins:write, already granted at connect).
 * https://developers.pinterest.com/docs/api/v5/pins-update
 */
export async function editOnPinterest(account: SocialAccount, platformPostId: string, text: string): Promise<void> {
  try {
    await ensureValidToken(account, 'pinterest', refreshPinterestToken);
  } catch (error) {
    // error-reporting: log-only — the call below answers Pinterest's own 401 if the token is really dead
    console.warn('Pinterest token refresh failed, attempting the edit with the current token:', error);
  }
  if (!account.accessToken) throw new Error(`No Pinterest access token found for account: ${account.accountName} (401)`);
  const response = await fetch(`${getPinterestApiBaseUrl()}/v5/pins/${encodeURIComponent(platformPostId)}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${account.accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ description: text }),
  });
  if (response.ok) return;
  // error-reporting: log-only — read only for the message below
  const detail = await response.text().catch(() => '');
  // Pinterest refusing our app, not the token (`isPinterestAppAccessRefused`,
  // a 401 `code 3` on a pin edit, #3231): `editPublishedPost`
  // reads this as `app_access_refused`, which never asks for a reconnect.
  if ((response.status === 401 || response.status === 403) && isPinterestAppAccessRefused(detail)) {
    throw new Error(`Pinterest refused Antwork's app access to this account (${response.status}): ${detail.slice(0, 300)}`);
  }
  throw new Error(`Pinterest edit failed (${response.status}): ${detail || response.statusText}`);
}
