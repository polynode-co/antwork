import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import { PreflightRejectionError } from '../common/error-parser';
import { TIKTOK_SEND_TO_APP } from './post-settings';

/**
 * TikTok's cap on videos waiting in a creator's app, once an account met it.
 *
 * The cap belongs to the account, so the posts of one batch all meet it. Each
 * used to ask TikTok and be refused on its own. The first refusal now marks the
 * account (`tiktokPendingShareLimitAt`), and a post about to be sent to the app
 * within `PENDING_SHARE_HOLD_MS` of it stops before calling TikTok, failed with
 * the same advice, ready for Retry.
 *
 * Only a minute, because TikTok does not say when the owner clears the app: the
 * next post after it asks again, and a refusal starts another minute. A Retry
 * is dispatched a minute after it is pressed (`requeueFailedPost`), so one
 * pressed after the refusal is not held by it. Posts sent directly are not
 * under this cap and never read the mark.
 */
export const PENDING_SHARE_HOLD_MS = 60 * 1000;

export const TIKTOK_PENDING_SHARE_LIMIT_MESSAGE =
  `TikTok holds at most ${TIKTOK_SEND_TO_APP.pendingLimit} videos waiting in your TikTok app in any 24 hours, and this ` +
  'account has reached that. Open the TikTok app and post or delete the videos waiting there, then send this one again ' +
  'later, or post it directly from Antwork instead.';

/** A post stopped by the mark: TikTok was not called for it. */
export class TikTokPendingShareHoldError extends PreflightRejectionError {
  /** Read instead of `instanceof`, for the reason `isPreflightRejection` gives. */
  readonly isTikTokPendingShareHold = true as const;

  constructor() {
    super(TIKTOK_PENDING_SHARE_LIMIT_MESSAGE);
    this.name = 'TikTokPendingShareHoldError';
  }
}

export function isTikTokPendingShareHold(error: unknown): error is TikTokPendingShareHoldError {
  return error instanceof Error && (error as Partial<TikTokPendingShareHoldError>).isTikTokPendingShareHold === true;
}

/**
 * Throws when TikTok refused this account for the cap within the last minute.
 * Reads the account again: a post of the same batch may have met the cap while
 * this one was being prepared.
 */
export async function assertNoPendingShareHold(accountId: string): Promise<void> {
  let markedAt: number | undefined;
  try {
    const snap = await getAdminDb().collection('social_accounts').doc(accountId).get();
    markedAt = (snap.data()?.tiktokPendingShareLimitAt as Timestamp | undefined)?.toMillis();
  } catch (error) {
    // error-reporting: log-only — unread, the post goes to TikTok, which answers for itself.
    console.warn(`[tiktok] could not read the pending-video mark on account ${accountId}:`, error);
  }
  if (markedAt !== undefined && Date.now() - markedAt < PENDING_SHARE_HOLD_MS) throw new TikTokPendingShareHoldError();
}

/** Marks the account as just refused for the cap. Never throws. */
export async function markPendingShareLimit(accountId: string): Promise<void> {
  try {
    await getAdminDb().collection('social_accounts').doc(accountId).update({ tiktokPendingShareLimitAt: Timestamp.now() });
  } catch (error) {
    // error-reporting: log-only — without the mark the next post asks TikTok itself.
    console.warn(`[tiktok] could not mark the pending-video cap on account ${accountId}:`, error);
  }
}
