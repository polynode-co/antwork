import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { unschedulePostById } from '@/lib/posts/unschedule-post';
import { reportServerError } from '@/lib/server-error-reporting';

/**
 * Scheduled posts on `accountIds` back to draft, marked `trialHeldAt` so
 * `restoreTrialHeldPosts` puts them back once their account is active again.
 *
 * A post on a paused account would fail at its slot as `account_paused`.
 * Through `unschedulePostById`, so each Cloud Task is cancelled too. Posts on
 * any other account are not read. Idempotent: a held post is a draft, so a
 * second run finds nothing. Best-effort per post (one that cannot move keeps
 * its old behaviour); one report per call, under `scope`.
 */
export async function holdPostsOnPausedAccounts(
  userId: string,
  accountIds: ReadonlySet<string>,
  nowMs: number,
  scope: string
): Promise<number> {
  if (accountIds.size === 0) return 0;
  const posts = getAdminDb().collection('posts');
  const scheduled = await posts.where('ownerId', '==', userId).where('status', '==', 'scheduled').get();
  const onPaused = scheduled.docs.filter((doc) => accountIds.has(doc.get('accountId')) && !doc.get('deletedAt'));
  let held = 0;
  let firstError: unknown = null;
  for (const doc of onPaused) {
    try {
      await unschedulePostById(doc.id, doc.data());
      await posts.doc(doc.id).update({ trialHeldAt: Timestamp.fromMillis(nowMs) });
      held += 1;
    } catch (error) {
      // error-reporting: log-only — counted and reported once below; the post then fails as `account_paused`.
      firstError ??= error;
    }
  }
  if (firstError) {
    await reportServerError(firstError, scope, { distinctId: userId, held });
  }
  return held;
}
