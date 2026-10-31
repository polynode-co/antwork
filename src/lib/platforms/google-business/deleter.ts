import type { SocialAccount } from '@/types/database';
import { GoogleBusinessApiError, MY_BUSINESS_V4_BASE, googleBusinessAccountRequest } from './api';

/**
 * Delete a local post: `DELETE v4/{name}`, where `platformPostId` is the
 * post's resource name as the publisher stored it. A post already gone on
 * Google's side (404) counts as deleted.
 */
export async function deleteFromGoogleBusiness(account: SocialAccount, platformPostId: string): Promise<void> {
  if (!/^accounts\/[^/]+\/locations\/[^/]+\/localPosts\/[^/]+$/.test(platformPostId)) {
    throw new Error(`Google Business Profile delete failed (400): not a post name: ${platformPostId}`);
  }
  try {
    await googleBusinessAccountRequest(account, `${MY_BUSINESS_V4_BASE}/${platformPostId}`, 'delete', { method: 'DELETE' });
  } catch (error) {
    // error-reporting: log-only — a 404 is the delete already done; anything
    // else is rethrown for the delete route to record
    if (error instanceof GoogleBusinessApiError && error.status === 404) return;
    throw error;
  }
}
