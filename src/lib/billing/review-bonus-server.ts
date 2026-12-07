import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { millis } from './entitlements';
import {
  REVIEW_BONUSES_COLLECTION,
  REVIEW_BONUS_DAYS,
  extendedTrialEnd,
  reviewBonusEligibility,
  reviewBonusSites,
  type ReviewBonusEligibility,
  type ReviewSite,
} from './review-bonus';

/** Whether the user has published at least one post: one count of at most one. */
export async function hasPublishedPost(userId: string): Promise<boolean> {
  const snapshot = await getAdminDb()
    .collection('posts')
    .where('ownerId', '==', userId)
    .where('status', '==', 'published')
    .limit(1)
    .count()
    .get();
  return snapshot.data().count > 0;
}

/**
 * Where this user stands with the bonus, reading posts only when the user
 * document alone does not already answer.
 */
export async function reviewBonusEligibilityFor(
  userId: string,
  user: Record<string, unknown> | undefined,
  nowMs: number = Date.now()
): Promise<ReviewBonusEligibility> {
  const withoutPosts = reviewBonusEligibility(user, nowMs, true);
  if (withoutPosts !== 'eligible') return withoutPosts;
  return reviewBonusEligibility(user, nowMs, await hasPublishedPost(userId));
}

/** What the trial banner offers: the days and the external sites, or `null` when not eligible. */
export interface ReviewOffer {
  days: number;
  sites: ReviewSite[];
}

export async function reviewOfferFor(
  userId: string,
  user: Record<string, unknown> | undefined,
  nowMs: number = Date.now()
): Promise<ReviewOffer | null> {
  const status = await reviewBonusEligibilityFor(userId, user, nowMs);
  return status === 'eligible' ? { days: REVIEW_BONUS_DAYS, sites: reviewBonusSites() } : null;
}

export type GrantReviewBonusResult =
  | { ok: true; trialEndsAt: number }
  | { ok: false; reason: Exclude<ReviewBonusEligibility, 'eligible'> };

/**
 * Add `REVIEW_BONUS_DAYS` to the trial, once per account, for a review on
 * `site` (`testimonial`, or an id from `REVIEW_BONUS_SITES`) with an optional
 * self-reported `link`.
 *
 * The eligibility check, the new end and the record are one transaction, so
 * two claims cannot both extend. The "trial ends soon" notice latches are
 * cleared so the hourly sweep sends it again for the new end, and the record
 * in `review_bonuses` is what the admin list reads.
 */
export async function grantReviewBonus(
  userId: string,
  input: { site: string; link: string | null },
  nowMs: number = Date.now()
): Promise<GrantReviewBonusResult> {
  const db = getAdminDb();
  const userRef = db.collection('users').doc(userId);
  // Outside the transaction: posts are only ever added, so a stale "yes" cannot be wrong.
  const hasPublished = await hasPublishedPost(userId);

  const recordRef = db.collection(REVIEW_BONUSES_COLLECTION).doc(userId);

  const result = await db.runTransaction(async (tx): Promise<GrantReviewBonusResult> => {
    const [snap, record] = await Promise.all([tx.get(userRef), tx.get(recordRef)]);
    // The record is the second latch: the user field alone would do, but this one no client can reach at all.
    if (record.exists) return { ok: false, reason: 'already_granted' };
    const user = snap.data();
    const status = reviewBonusEligibility(user, nowMs, hasPublished);
    if (status !== 'eligible') return { ok: false, reason: status };
    const endMs = millis(user!.proTrialEndsAt)!;
    const newEndMs = extendedTrialEnd(endMs);
    const grantedAt = Timestamp.fromMillis(nowMs);
    tx.update(userRef, {
      proTrialEndsAt: Timestamp.fromMillis(newEndMs),
      reviewBonusGrantedAt: grantedAt,
      reviewBonusSite: input.site,
      // The notice went out for the old end: the sweep sends it again for the new one.
      proTrialEndingNotifiedAt: FieldValue.delete(),
      proTrialEndingStakes: FieldValue.delete(),
    });
    tx.set(recordRef, {
      uid: userId,
      email: typeof user!.email === 'string' ? user!.email : null,
      site: input.site,
      link: input.link,
      days: REVIEW_BONUS_DAYS,
      trialEndsBefore: Timestamp.fromMillis(endMs),
      trialEndsAfter: Timestamp.fromMillis(newEndMs),
      grantedAt,
    });
    return { ok: true, trialEndsAt: newEndMs };
  });

  if (result.ok) {
    await captureServer(
      userId,
      EVENTS.REVIEW_BONUS_GRANTED,
      { site: input.site, has_link: input.link !== null, days: REVIEW_BONUS_DAYS },
      { set: { review_bonus_site: input.site }, setOnce: { review_bonus_granted_at: new Date(nowMs).toISOString() } }
    );
  }
  return result;
}
