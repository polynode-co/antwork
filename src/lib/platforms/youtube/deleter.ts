import type { SocialAccount } from '@/types/database';
import { ensureValidToken } from '../common/token-utils';
import { refreshYouTubeToken } from './token';

export async function deleteFromYouTube(
  account: SocialAccount,
  platformPostId: string
): Promise<void> {
  try {
    await ensureValidToken(account, 'youtube', refreshYouTubeToken);
  } catch (error) {
    console.warn('YouTube token refresh failed, attempting delete with current token:', error);
  }

  if (!account.accessToken) {
    throw new Error(`No YouTube access token found for account: ${account.accountName}`);
  }

  const url = `https://www.googleapis.com/youtube/v3/videos?id=${encodeURIComponent(platformPostId)}`;

  const response = await fetch(url, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${account.accessToken}`,
    },
  });

  if (response.status === 404) {
    console.log(`YouTube video ${platformPostId} already removed (404)`);
    return;
  }

  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    throw new Error(`YouTube delete failed (${response.status}): ${errorText || response.statusText}`);
  }
}
