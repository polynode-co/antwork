import type { SocialAccount } from '@/types/database';
import { MastodonApiError, instanceUrlFor, mastodon, tokenFor } from './api';

/**
 * Delete a post: `DELETE /api/v1/statuses/:id`. A status that is already gone
 * answers 404, which counts as deleted, so a second delete is a no-op.
 */
export async function deleteFromMastodon(account: SocialAccount, platformPostId: string): Promise<void> {
  try {
    await mastodon(instanceUrlFor(account), `/api/v1/statuses/${encodeURIComponent(platformPostId)}`, {
      method: 'DELETE',
      token: tokenFor(account),
    });
  } catch (error) {
    // error-reporting: log-only — a 404 is the post already being gone, the
    // outcome asked for; anything else rethrows to the delete route
    if (error instanceof MastodonApiError && error.status === 404) return;
    throw error;
  }
}
