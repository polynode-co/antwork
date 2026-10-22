import type { SocialAccount } from '@/types/database';
import { xrpc } from './api';
import { decodePostId, parseAtUri } from './post-uri';
import { pdsUrlFor, withBlueskySession } from './token';

/**
 * Delete a post: `com.atproto.repo.deleteRecord` with the rkey from its at://
 * uri. Deleting a record that is already gone succeeds, so a second delete is
 * a no-op rather than an error.
 */
export async function deleteFromBluesky(account: SocialAccount, platformPostId: string): Promise<void> {
  const { uri } = decodePostId(platformPostId);
  const parsed = parseAtUri(uri);
  if (!parsed) throw new Error(`Bluesky delete failed (400): not an at:// post uri: ${uri}`);

  await withBlueskySession(account, (token) =>
    xrpc(pdsUrlFor(account), 'com.atproto.repo.deleteRecord', {
      token,
      json: { repo: parsed.repo, collection: parsed.collection, rkey: parsed.rkey },
    }),
  );
}
