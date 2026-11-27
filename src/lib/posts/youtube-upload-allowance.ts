import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { hasPaidPro } from '@/lib/billing/entitlements';
import { log } from '@/lib/log';
import { nextPacificMidnight } from '@/lib/posts/our-side-failure';
import type { PlatformError } from '@/types/database';

/**
 * YouTube gives Antwork's Google project one shared allowance of video uploads
 * a day, for every user together, reset at midnight Pacific. Part of it is
 * kept for workspaces on a paid plan (#3493): once
 * Antwork's own count for the day reaches `limit - reserve`, an upload for a
 * workspace without a paid plan is not sent and waits for the reset, the way
 * a post waits when YouTube itself says the allowance is used up (#3065).
 *
 * Both numbers live here, and only here: change them when Google does.
 */
export const YOUTUBE_UPLOAD_ALLOWANCE = {
  /** Google's "Video Uploads per day" for the project. */
  dailyLimit: 100,
  /** How many of them only paid workspaces may use. */
  paidReserve: 35,
} as const;

/** One document per Pacific day, `{ count, updatedAt }`. Server-only. */
export const YOUTUBE_UPLOAD_COUNTS = 'youtube_upload_counts';

/** The Pacific calendar day of `now` ("2026-11-27"), the day Google counts uploads in. */
export function pacificDayKey(now: Date): string {
  // en-CA writes dates as YYYY-MM-DD; the zone follows daylight saving.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

/**
 * Whether an upload goes out with `count` uploads already sent today. A paid
 * workspace sends until the allowance itself runs out (YouTube's own refusal
 * then waits, #3065); the rest stop at the reserve.
 */
export function mayUseAllowance(
  count: number,
  paid: boolean,
  allowance: { dailyLimit: number; paidReserve: number } = YOUTUBE_UPLOAD_ALLOWANCE,
): boolean {
  return paid || count < allowance.dailyLimit - allowance.paidReserve;
}

export type UploadSlot =
  | { send: true; /** The day counted, to give the slot back; null when nothing was counted. */ day: string | null }
  | { send: false; retryAfter: Date };

/**
 * Take one of today's uploads before calling YouTube, or say when to wait
 * until. Every attempt that reaches YouTube is counted, retries included.
 *
 * A transaction, so two uploads at the same moment cannot both take the last
 * slot outside the reserve: the one that commits second re-reads the count.
 * An unreadable count sends the upload (YouTube's own refusal still waits).
 */
export async function takeYouTubeUploadSlot(db: Firestore, paid: boolean, now: Date = new Date()): Promise<UploadSlot> {
  const day = pacificDayKey(now);
  try {
    const ref = db.collection(YOUTUBE_UPLOAD_COUNTS).doc(day);
    return await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const raw = snap.exists ? Number(snap.data()?.count) : 0;
      const count = Number.isFinite(raw) ? raw : 0;
      if (!mayUseAllowance(count, paid)) return { send: false as const, retryAfter: nextPacificMidnight(now) };
      tx.set(ref, { count: count + 1, updatedAt: Timestamp.now() }, { merge: true });
      return { send: true as const, day };
    });
  } catch (error) {
    // error-reporting: log-only — the count is a courtesy to paid workspaces;
    // an upload it cannot decide goes out, and YouTube's refusal still waits.
    log.warn('YouTube upload count unreadable; sending', {
      event: 'youtube_upload_count_failed',
      error: error instanceof Error ? error.message : String(error),
    });
    return { send: true, day: null };
  }
}

/** Give a slot back when the upload never reached YouTube (our own pre-flight refused it). */
export async function returnYouTubeUploadSlot(db: Firestore, day: string | null): Promise<void> {
  if (!day) return;
  try {
    await db.collection(YOUTUBE_UPLOAD_COUNTS).doc(day).update({ count: FieldValue.increment(-1) });
  } catch (error) {
    // error-reporting: log-only — one slot over-counted for the day, which only
    // makes the reserve start one upload early.
    log.warn('YouTube upload slot not returned', { event: 'youtube_upload_slot_return_failed', error: String(error) });
  }
}

/**
 * Whether the workspace's plan is a paid subscription: its owner (who pays for
 * it) has a live paid subscription. A trial and Free are not paid, and neither
 * is a comp. `null` when it cannot be read. `knownOwnerId` saves the
 * workspace read when the caller already has it.
 */
export async function workspaceHasPaidPlan(db: Firestore, workspaceId: string, knownOwnerId?: string): Promise<boolean | null> {
  try {
    const ownerId = knownOwnerId ?? (await db.collection('workspaces').doc(workspaceId).get()).data()?.ownerId;
    if (typeof ownerId !== 'string' || !ownerId) return false;
    const owner = await db.collection('users').doc(ownerId).get();
    return hasPaidPro(owner.data());
  } catch (error) {
    // error-reporting: log-only — the caller fails open.
    log.warn('workspace plan unreadable', { event: 'youtube_upload_plan_read_failed', workspaceId, error: String(error) });
    return null;
  }
}

/**
 * How long after paid workspaces' waiting uploads the others are released,
 * once the allowance resets: enough for the paid ones' tasks to run first.
 */
export const UNPAID_RELEASE_DELAY_MS = 10 * 60 * 1000;

/**
 * The order the hourly retry releases due posts in: YouTube uploads of paid
 * workspaces first, then everything else, then the other YouTube uploads,
 * marked `later` (`UNPAID_RELEASE_DELAY_MS`). Order within each group is kept.
 * Plans are read only for YouTube uploads.
 */
export async function releaseOrder<T extends { youtube: boolean }>(
  items: T[],
  isPaid: (item: T) => Promise<boolean>,
): Promise<{ item: T; later: boolean }[]> {
  const paidFlags = await Promise.all(items.map((item) => (item.youtube ? isPaid(item) : Promise.resolve(true))));
  const paidYouTube = items.filter((item, i) => item.youtube && paidFlags[i]);
  const other = items.filter((item) => !item.youtube);
  const unpaidYouTube = items.filter((item, i) => item.youtube && !paidFlags[i]);
  return [
    ...paidYouTube.map((item) => ({ item, later: false })),
    ...other.map((item) => ({ item, later: false })),
    ...unpaidYouTube.map((item) => ({ item, later: true })),
  ];
}

/** "2026-11-28 08:05 UTC". */
function utcStamp(at: Date): string {
  const iso = at.toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

/**
 * The stored state of an upload waiting for the reset: waiting, not failed,
 * with when it goes out, and nothing about the user's channel, connection or
 * plan. Its message is matched by `isYouTubeProjectUploadQuota`, so every
 * reader treats it as the project's allowance (`failureKind` `ours`).
 */
export function youtubeAllowanceWait(retryAfter: Date): PlatformError {
  return {
    status: 'failed',
    errorMessage: "Waiting for YouTube's daily upload allowance for Antwork to reset.",
    actionableAdvice:
      `YouTube gives Antwork a set number of video uploads a day, shared by everyone who posts with Antwork, and today's are in use. ` +
      `Your channel and connection are fine, and there is nothing to do: Antwork uploads this video on its own within an hour of the reset at midnight Pacific Time (${utcStamp(retryAfter)}).`,
  };
}

/**
 * An upload that has waited its whole window (`YOUTUBE_QUOTA_RETRY_WINDOW_MS`)
 * and would wait again: no longer retried, so it says what to do instead.
 */
export function youtubeAllowanceGaveUp(): PlatformError {
  return {
    status: 'failed',
    errorMessage: "YouTube's daily upload allowance for Antwork was in use for three days running.",
    actionableAdvice:
      'This video was not uploaded. Your channel and connection are fine. Schedule it again, and Antwork uploads it then.',
  };
}
