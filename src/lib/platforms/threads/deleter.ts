import type { SocialAccount } from '@/types/database';
import { ensureValidToken } from '../common/token-utils';
import { refreshThreadsToken } from './token';

export async function deleteFromThreads(
  account: SocialAccount,
  platformPostId: string
): Promise<void> {
  try {
    await ensureValidToken(account, 'threads', refreshThreadsToken);
  } catch (error) {
    console.warn('Threads token refresh failed, attempting delete with current token:', error);
  }

  if (!account.accessToken) {
    throw new Error(`No Threads access token found for account: ${account.accountName}`);
  }

  const url = `https://graph.threads.net/v1.0/${encodeURIComponent(platformPostId)}?access_token=${encodeURIComponent(account.accessToken)}`;

  const response = await fetch(url, { method: 'DELETE' });

  if (response.status === 404) {
    console.log(`Threads post ${platformPostId} already removed (404)`);
    return;
  }

  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    throw new Error(`Threads delete failed (${response.status}): ${errorText || response.statusText}`);
  }

  const data = await response.json().catch(() => ({}));
  if (data && data.success === false) {
    throw new Error(`Threads delete returned success=false for post ${platformPostId}`);
  }
}
