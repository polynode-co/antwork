import type { SocialAccount } from '@/types/database';
import { MY_BUSINESS_V4_BASE, googleBusinessAccountRequest } from './api';

/**
 * Change a live local post's text: `PATCH v4/{name}?updateMask=summary`.
 * https://developers.google.com/my-business/reference/rest/v4/accounts.locations.localPosts/patch
 */
export async function editOnGoogleBusiness(account: SocialAccount, platformPostId: string, text: string): Promise<void> {
  if (!/^accounts\/[^/]+\/locations\/[^/]+\/localPosts\/[^/]+$/.test(platformPostId)) {
    throw new Error(`Google Business Profile edit failed (400): not a post name: ${platformPostId}`);
  }
  await googleBusinessAccountRequest(account, `${MY_BUSINESS_V4_BASE}/${platformPostId}?updateMask=summary`, 'edit', {
    method: 'PATCH',
    body: { summary: text },
  });
}
