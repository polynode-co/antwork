import { getAdminDb } from '@/lib/firebase-admin';
import { unschedulePostById } from '@/lib/posts/unschedule-post';
import { reportServerError } from '@/lib/server-error-reporting';

/** Cloud Tasks deletes in flight at once; a disconnect can strand a long queue. */
const CONCURRENCY = 10;

/**
 * Move every scheduled post on a disconnected account back to draft.
 *
 * Left scheduled, they stay bound to the released account and each one fails
 * at its slot as `account_disconnected`. On 2026-11-03 one workspace
 * disconnected Threads with posts queued and got a failure every 30
 * minutes for a day. As drafts they keep their text, media and `scheduledFor`,
 * so after a reconnect they go out again with one schedule.
 *
 * `unschedulePostById` cancels each Cloud Task as well. A status write alone
 * would leave the task alive and the post would still fire.
 *
 * Best-effort per post. The account is already released, so a post that cannot
 * be moved does what it did before this existed: it fails at its slot and says
 * the account was disconnected. Returns how many posts were moved.
 */
export async function draftScheduledPostsForAccount(
  accountId: string,
  ownerId: string,
): Promise<number> {
  const snap = await getAdminDb()
    .collection('posts')
    .where('accountId', '==', accountId)
    .where('status', '==', 'scheduled')
    .get();

  let moved = 0;
  let firstError: unknown = null;
  let failed = 0;
  const docs = snap.docs;
  for (let i = 0; i < docs.length; i += CONCURRENCY) {
    await Promise.all(
      docs.slice(i, i + CONCURRENCY).map(async (doc) => {
        try {
          await unschedulePostById(doc.id, doc.data());
          moved += 1;
        } catch (error) {
          // error-reporting: log-only — counted here and reported once below.
          failed += 1;
          firstError ??= error;
        }
      }),
    );
  }

  // One report per disconnect, not one per post: the same cause behind 100
  // posts is one issue.
  if (firstError) {
    await reportServerError(firstError, 'socials.disconnect.draft_scheduled', {
      distinctId: ownerId,
      failed,
      moved,
    });
  }
  return moved;
}
