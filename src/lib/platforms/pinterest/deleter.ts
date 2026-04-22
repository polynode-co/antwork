import type { SocialAccount } from '@/types/database';
import { ensureValidToken } from '../common/token-utils';
import { refreshPinterestToken, getPinterestApiBaseUrl } from './token';

export async function deleteFromPinterest(
  account: SocialAccount,
  platformPostId: string
): Promise<void> {
  try {
    await ensureValidToken(account, 'pinterest', refreshPinterestToken);
  } catch (error) {
    console.warn('Pinterest token refresh failed, attempting delete with current token:', error);
  }

  if (!account.accessToken) {
    throw new Error(`No Pinterest access token found for account: ${account.accountName}`);
  }

  const url = `${getPinterestApiBaseUrl()}/v5/pins/${encodeURIComponent(platformPostId)}`;

  const response = await fetch(url, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${account.accessToken}`,
    },
  });

  if (response.status === 404) {
    console.log(`Pinterest pin ${platformPostId} already removed (404)`);
    return;
  }

  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    throw new Error(`Pinterest delete failed (${response.status}): ${errorText || response.statusText}`);
  }
}
