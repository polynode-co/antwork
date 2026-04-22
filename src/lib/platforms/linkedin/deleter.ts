import type { SocialAccount } from '@/types/database';
import { ensureValidToken } from '../common/token-utils';
import { refreshLinkedInToken } from './token';

export async function deleteFromLinkedIn(
  account: SocialAccount,
  platformPostId: string
): Promise<void> {
  try {
    await ensureValidToken(account, 'linkedin', refreshLinkedInToken);
  } catch (error) {
    console.warn('LinkedIn token refresh failed, attempting delete with current token:', error);
  }

  const urn = platformPostId.startsWith('urn:li:') ? platformPostId : `urn:li:share:${platformPostId}`;
  const url = `https://api.linkedin.com/v2/ugcPosts/${encodeURIComponent(urn)}`;

  const response = await fetch(url, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${account.accessToken}`,
      'X-Restli-Protocol-Version': '2.0.0',
      'LinkedIn-Version': '202601',
    },
  });

  if (response.status === 404 || response.status === 410) {
    console.log(`LinkedIn post ${urn} already removed (status ${response.status})`);
    return;
  }

  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    throw new Error(`LinkedIn delete failed (${response.status}): ${errorText || response.statusText}`);
  }
}
