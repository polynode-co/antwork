import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';

/**
 * One publish at a time per post and platform.
 *
 * The publish route's only guards were "not already `success`" and "still
 * `scheduled`", read before a platform call that can take minutes. Two
 * deliveries running at once both passed them and both posted: publish_post
 * on a post whose upload was still running (its 25s wait ends with
 * `pending`, and agents called it again), or a "publish now" while the
 * post's own task was mid-attempt. Each mints its own Cloud Task with no
 * delay, so the second ran beside the first, and the post went out twice.
 *
 * `publishClaims.<platform>` is taken in a transaction right before the
 * platform call. A delivery that finds a live claim does not call the
 * platform. The claim is released when the call throws (nothing went out,
 * so a retry may run) and kept on success, where `platformStatus` answers
 * every later delivery anyway. A claim outlives Cloud Run's 900s request
 * timeout, so an attempt killed mid-upload still holds it through the
 * queue's retries: a post marked failed with "check, then publish again"
 * (`heldClaimOutcome`) is the better failure than a second copy on the
 * user's account.
 */
export const PUBLISH_CLAIM_TTL_MS = 20 * 60 * 1000;

export const PUBLISH_CLAIMS_FIELD = 'publishClaims';

export interface PublishClaim {
  token: string;
}

/** Takes the claim, or null when another delivery holds a live one. */
export async function claimPublish(
  postId: string,
  platform: string,
  attempt: number,
  now: number = Date.now(),
): Promise<PublishClaim | null> {
  const db = getAdminDb();
  const ref = db.collection('posts').doc(postId);
  const token = `${now}-${attempt}-${Math.random().toString(36).slice(2, 10)}`;
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const claims = (snap.data()?.[PUBLISH_CLAIMS_FIELD] ?? {}) as Record<string, { at?: Timestamp } | undefined>;
    const held = claims[platform]?.at;
    const heldAt = held && typeof held.toMillis === 'function' ? held.toMillis() : null;
    if (heldAt !== null && now - heldAt < PUBLISH_CLAIM_TTL_MS) return null;
    tx.update(ref, { [`${PUBLISH_CLAIMS_FIELD}.${platform}`]: { at: Timestamp.fromMillis(now), attempt, token } });
    return { token };
  });
}

/**
 * What a delivery does when another one holds the claim.
 *
 * It used to answer 200 "in progress", which Cloud Tasks takes as done and
 * deletes the task. When the holder had been killed mid-call (an app instance
 * out of memory, #2924) nothing ever ran again: the post sat
 * at `scheduled` until the stuck-post check found it a day later.
 *
 * - `retry`: answer non-2xx, so the queue comes back later. By then the
 *   holder has finished (`platformStatus` says success, or the post failed)
 *   or died.
 * - `give_up`: the last attempt still finds the claim, so the holder died
 *   mid-call. Posting again could make a second copy, so the post is marked
 *   failed and its owner checks the network before publishing again.
 */
export function heldClaimOutcome(attempt: number, maxAttempts: number): 'retry' | 'give_up' {
  return attempt >= maxAttempts - 1 ? 'give_up' : 'retry';
}

/**
 * After a call nobody can tell the end of (`isUploadOutcomeUnknown`): the claim
 * stays, so the file still counts as this post's (`postHoldsFile`), but as an
 * expired one, so the owner's own "publish again" can take it at once.
 */
export async function keepUnknownClaim(postId: string, platform: string): Promise<void> {
  try {
    await getAdminDb()
      .collection('posts')
      .doc(postId)
      .update({ [`${PUBLISH_CLAIMS_FIELD}.${platform}.at`]: Timestamp.fromMillis(0) });
  } catch (error) {
    // error-reporting: log-only — the live claim stays instead, and expires on its own.
    console.warn('[publish-claim] could not mark %s/%s as unknown:', postId, platform, error instanceof Error ? error.message : error);
  }
}

/** Gives the claim back after a platform call that threw. Best-effort: the TTL frees it otherwise. */
export async function releasePublishClaim(postId: string, platform: string): Promise<void> {
  try {
    await getAdminDb()
      .collection('posts')
      .doc(postId)
      .update({ [`${PUBLISH_CLAIMS_FIELD}.${platform}`]: FieldValue.delete() });
  } catch (error) {
    // error-reporting: log-only — the claim expires on its own (PUBLISH_CLAIM_TTL_MS).
    console.warn('[publish-claim] release failed for %s/%s:', postId, platform, error instanceof Error ? error.message : error);
  }
}
