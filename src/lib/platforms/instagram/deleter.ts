import type { SocialAccount } from '@/types/database';
import { ensureValidToken } from '../common/token-utils';
import { refreshInstagramToken } from './token';

export async function deleteFromInstagram(
  account: SocialAccount,
  platformPostId: string
): Promise<void> {
  try {
    await ensureValidToken(account, 'instagram', refreshInstagramToken);
  } catch (error) {
    console.warn('Instagram token refresh failed, attempting delete with current token:', error);
  }

  if (!account.accessToken) {
    throw new Error(`No Instagram access token found for account: ${account.accountName}`);
  }

  // Instagram Graph API supports DELETE on media created via Content Publishing.
  // Requires the same access token used to publish.
  const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(platformPostId)}?access_token=${encodeURIComponent(account.accessToken)}`;

  const response = await fetch(url, { method: 'DELETE' });

  if (response.status === 404) {
    console.log(`Instagram post ${platformPostId} already removed (404)`);
    return;
  }

  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    throw new Error(`Instagram delete failed (${response.status}): ${errorText || response.statusText}`);
  }

  const data = await response.json().catch(() => ({}));
  if (data && data.success === false) {
    throw new Error(`Instagram delete returned success=false for post ${platformPostId}`);
  }
}
