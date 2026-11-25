/**
 * An X account's subscription tier, and the text limit it gives.
 *
 * X API v2 returns `subscription_type` on the user object (`Basic`, `Premium`,
 * `PremiumPlus` or `None`, X changelog 2023-11-20), and POST /2/tweets takes a
 * long post of up to 25,000 characters from a subscriber (2024-08-20). An AI on
 * a Premium account was refused at 280 for a long post it was allowed to make
 * (prd 2026-11-11), so the tier is stored on the account as `xSubscriptionType`.
 *
 * It costs no extra X read: the field rides on the two `users/me` reads that
 * already happen, the one at connect and the daily follower snapshot
 * (`followers.ts`, about $0.010 a read). An account connected before this was
 * read is held to 280 until its next snapshot.
 */
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { accountTextLimit } from '../common/text-validations';

export const X_SUBSCRIPTION_FIELD = 'xSubscriptionType';

/**
 * When X last refused a long post from the account (`isXLongPostRefused`):
 * "This account cannot create Posts longer than 280 characters" while the
 * stored tier said Premium (prd 2026-11-25, #3415). X's answer outranks the
 * stored tier, so the account is held to 280 (`isXLongPostHeld`) until the
 * daily read sees the tier change or the hold runs out.
 */
export const X_LONG_POST_REFUSED_FIELD = 'xLongPostRefusedAt';

/** `subscription_type` from a users/me body's `data`, or null when X did not say. */
export function subscriptionTypeFrom(data: unknown): string | null {
  const value = (data as { subscription_type?: unknown } | null | undefined)?.subscription_type;
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/**
 * Store a tier read on users/me when it differs from the stored one.
 * Best-effort. A changed tier also lifts X's long-post refusal
 * (`refusedAt`): a lapse reads None, which holds to 280 anyway, and a new
 * subscription is what lets the account post long again. An unchanged tier
 * keeps it, since that tier is what X refused.
 */
export async function recordXSubscription(
  accountDocId: string | undefined,
  read: string | null,
  stored: unknown,
  refusedAt?: unknown
): Promise<void> {
  if (!accountDocId || !read || read === stored) return;
  try {
    await getAdminDb().collection('social_accounts').doc(accountDocId).update({
      [X_SUBSCRIPTION_FIELD]: read,
      ...(refusedAt != null ? { [X_LONG_POST_REFUSED_FIELD]: FieldValue.delete() } : {}),
    });
  } catch (error) {
    // error-reporting: log-only — the next daily read stores it; until then the account is held to 280
    console.warn('[x subscription] store failed:', error instanceof Error ? error.message : error);
  }
}

/** Mark the account after X refused a long post from it (`X_LONG_POST_REFUSED_FIELD`). Best-effort. */
export async function recordXLongPostRefused(accountDocId: string | undefined): Promise<void> {
  if (!accountDocId) return;
  try {
    await getAdminDb().collection('social_accounts').doc(accountDocId).update({ [X_LONG_POST_REFUSED_FIELD]: Timestamp.now() });
  } catch (error) {
    // error-reporting: log-only — a courtesy mark; this post's failure is recorded by the caller
    console.warn('[x subscription] long-post refusal store failed:', error instanceof Error ? error.message : error);
  }
}

/**
 * An X account's text limit from its doc: 25,000 for a subscriber, else
 * undefined (the static 280). Read only for an X post already over 280.
 */
export async function readXTextLimit(accountId: string): Promise<number | undefined> {
  try {
    const snap = await getAdminDb().collection('social_accounts').doc(accountId).get();
    return accountTextLimit('x', snap.exists ? (snap.data() as Record<string, unknown>) : null);
  } catch (error) {
    // error-reporting: log-only — unreadable means the static 280, which refuses rather than lets through
    console.warn('[x subscription] account read failed:', error instanceof Error ? error.message : error);
    return undefined;
  }
}
