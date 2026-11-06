import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { resolveBillingCycle } from '@/lib/billing-cycle';
import { countCommittedPosts } from '@/lib/quota-helpers';
import { unschedulePostById } from '@/lib/posts/unschedule-post';
import { reportServerError } from '@/lib/server-error-reporting';
import { PLANS, activeGraceEnd } from './entitlements';
import { accountIdsPausedOnFree } from './pro-subscription';

/** Cloud Tasks deletes in flight at once, as in `draftScheduledPostsForAccount`. */
const CONCURRENCY = 10;

/** What a drop to Free does to the posts still scheduled past a moment. */
export interface FreePostHoldPlan {
  /** Posts that go back to draft: `overCap` plus `onPausedAccounts`. */
  hold: FirebaseFirestore.QueryDocumentSnapshot[];
  /** Past Free's posts in their month (`PLANS.free.postsPerMonth`), latest first to go. */
  overCap: number;
  /** On an account Free pauses: they could not publish anyway. */
  onPausedAccounts: number;
  /** Still scheduled after the drop. */
  kept: number;
}

function toDate(value: unknown): Date | null {
  if (value instanceof Timestamp) return value.toDate();
  if (value instanceof Date) return value;
  return null;
}

/**
 * Which of a user's scheduled posts would stay on Free, from `fromMs` on.
 *
 * Free counts posts per month on `scheduledFor` (`countCommittedPosts`), but
 * only when a post is scheduled: a post queued during the trial was never
 * checked again, so posts scheduled for next month would all publish on Free.
 * This applies the cap to what is already queued:
 *   - a post on an account Free pauses goes to draft (it would fail at its
 *     slot as `account_paused`) and takes no slot;
 *   - per month, the earliest posts keep their slots up to Free's monthly
 *     posts, counting what that month already published before `fromMs`;
 *     the rest go to draft.
 * A moved-from-old-model user's grace (`freeGraceEndsAt`) is unlimited, so
 * posts before it are kept and not counted.
 *
 * `pausingAccountIds` is what will be paused: at the notice, the accounts the
 * drop would pause; at the drop, the ones `enforcePlanAccountLimit` paused.
 * Reads: the user's scheduled posts from `fromMs`, plus one count for the
 * month `fromMs` falls in.
 */
export async function planFreePostHold(input: {
  userId: string;
  user: FirebaseFirestore.DocumentData;
  fromMs: number;
  pausingAccountIds: ReadonlySet<string>;
}): Promise<FreePostHoldPlan> {
  const { userId, user, fromMs, pausingAccountIds } = input;
  const limit = PLANS.free.postsPerMonth;
  const snapshot = await getAdminDb()
    .collection('posts')
    .where('ownerId', '==', userId)
    .where('status', '==', 'scheduled')
    .where('scheduledFor', '>=', Timestamp.fromMillis(fromMs))
    .orderBy('scheduledFor', 'asc')
    .get();
  const posts = snapshot.docs.filter((doc) => !doc.get('deletedAt'));
  if (posts.length === 0) return { hold: [], overCap: 0, onPausedAccounts: 0, kept: 0 };

  const anchor = toDate(user.currentPeriodStart);
  const graceEnd = activeGraceEnd(user, fromMs);
  const firstCycle = resolveBillingCycle({ currentPeriodStart: anchor, now: new Date(fromMs) });
  // What the month the drop falls in already holds before it: published posts,
  // and posts that go out before `fromMs`.
  const before =
    limit === null ? 0 : await countCommittedPosts(userId, { start: firstCycle.start, end: new Date(fromMs) });

  const used = new Map<number, number>([[firstCycle.start.getTime(), before]]);
  const hold: FirebaseFirestore.QueryDocumentSnapshot[] = [];
  let overCap = 0;
  let onPausedAccounts = 0;
  let kept = 0;
  for (const doc of posts) {
    const at = toDate(doc.get('scheduledFor'));
    if (pausingAccountIds.has(doc.get('accountId') as string)) {
      hold.push(doc);
      onPausedAccounts += 1;
      continue;
    }
    if (limit === null || !at || (graceEnd !== null && at.getTime() < graceEnd)) {
      kept += 1;
      continue;
    }
    const cycle = resolveBillingCycle({ currentPeriodStart: anchor, now: at }).start.getTime();
    const n = used.get(cycle) ?? 0;
    if (n < limit) {
      used.set(cycle, n + 1);
      kept += 1;
    } else {
      hold.push(doc);
      overCap += 1;
    }
  }
  return { hold, overCap, onPausedAccounts, kept };
}

/**
 * The drop to Free: move the posts `planFreePostHold` holds back to draft.
 *
 * Through `unschedulePostById`, so each Cloud Task is cancelled too; a status
 * write alone would still publish. A draft keeps its text, media and
 * `scheduledFor`; `trialHeldAt` marks why it moved, for a restore on upgrade.
 * Best-effort per post: one that cannot be moved keeps its old behaviour
 * (publishes, or fails as `account_paused`). One report per user, not per post.
 */
export async function holdPostsOverFree(input: {
  userId: string;
  user: FirebaseFirestore.DocumentData;
  fromMs: number;
}): Promise<{ moved: number; overCap: number; onPausedAccounts: number; kept: number }> {
  const pausing = await accountIdsPausedOnFree(input.userId);
  const plan = await planFreePostHold({ ...input, pausingAccountIds: new Set(pausing) });

  let moved = 0;
  let failed = 0;
  let firstError: unknown = null;
  const posts = getAdminDb().collection('posts');
  for (let i = 0; i < plan.hold.length; i += CONCURRENCY) {
    await Promise.all(
      plan.hold.slice(i, i + CONCURRENCY).map(async (doc) => {
        try {
          await unschedulePostById(doc.id, doc.data());
          await posts.doc(doc.id).update({ trialHeldAt: Timestamp.fromMillis(input.fromMs) });
          moved += 1;
        } catch (error) {
          // error-reporting: log-only — counted here and reported once below.
          failed += 1;
          firstError ??= error;
        }
      })
    );
  }
  if (firstError) {
    await reportServerError(firstError, 'billing.trial_end.hold_posts', {
      distinctId: input.userId,
      failed,
      moved,
    });
  }
  return { moved, overCap: plan.overCap, onPausedAccounts: plan.onPausedAccounts, kept: plan.kept };
}
