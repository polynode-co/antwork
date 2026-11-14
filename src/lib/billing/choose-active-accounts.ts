import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { captureServer } from '@/lib/server-analytics';
import { reportServerError } from '@/lib/server-error-reporting';
import { EVENTS } from '@/lib/events';
import { pausedAccountBillingFields, unpausedAccountBillingFields } from '@/lib/socials/account-billing';
import { unschedulePostById } from '@/lib/posts/unschedule-post';
import { accountsByAge, pausingAccountLimit } from './pro-subscription';
import { restoreTrialHeldPosts } from './restore-held-posts';

/**
 * Which accounts stay active when the plan holds fewer than are connected.
 *
 * `enforcePlanAccountLimit` pauses the least-used accounts above the plan's limit
 * (a trial ended, a plan was cancelled). Until 2026-11-10 the only way to
 * change which ones was to disconnect an active account, which throws its
 * tokens away. Here the owner picks: the chosen accounts are active, every
 * other one is paused (`pausedAccountBillingFields`, tokens kept), the same
 * two writes the plan sync makes, so nothing new can drift.
 *
 * Owner-wide, like the limit: the accounts are the caller's own
 * (`ownerId == userId`), across their workspaces. A member owns none, so a
 * member's call has nothing to choose from.
 */

export type ChooseActiveRefusalCode = 'no_account_limit' | 'too_many_accounts' | 'unknown_account' | 'none_chosen';

export class ChooseActiveRefusal extends Error {
  constructor(
    readonly code: ChooseActiveRefusalCode,
    message: string,
    readonly limit: number | null = null
  ) {
    super(message);
    this.name = 'ChooseActiveRefusal';
  }
}

export interface ActiveAccountOption {
  id: string;
  platform: string;
  accountName: string;
  accountHandle: string;
  profileImageUrl: string;
  workspaceId: string | null;
  active: boolean;
}

export interface ActiveAccountChoice {
  /** Accounts the plan keeps active; `null` when the plan pauses nothing. */
  limit: number | null;
  /** Active first, then paused, each oldest first. */
  accounts: ActiveAccountOption[];
}

function option(doc: FirebaseFirestore.QueryDocumentSnapshot, active: boolean): ActiveAccountOption {
  const data = doc.data();
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  return {
    id: doc.id,
    platform: str(data.platform),
    accountName: str(data.accountName),
    accountHandle: str(data.accountHandle),
    profileImageUrl: str(data.profileImageUrl),
    workspaceId: typeof data.workspaceId === 'string' ? data.workspaceId : null,
    active,
  };
}

/** What the owner chooses from: their active and paused accounts, and the limit. */
export async function activeAccountChoice(userId: string): Promise<ActiveAccountChoice> {
  const [limit, { live, paused }] = await Promise.all([pausingAccountLimit(userId), accountsByAge(userId)]);
  return {
    limit,
    accounts: [...live.map((d) => option(d, true)), ...paused.map((d) => option(d, false))],
  };
}

export interface ChooseActiveResult {
  paused: number;
  restored: number;
  /** Scheduled posts on the accounts just paused, moved to draft until the account is back. */
  postsHeld: number;
  /** Posts held earlier on the accounts just brought back, put back on schedule. */
  postsRestored: number;
}

/**
 * Keep exactly `keepIds` active (at most the plan's limit) and pause the rest.
 *
 * Posts scheduled on an account this pauses would fail at publish as
 * `account_paused`, so they move to draft marked `trialHeldAt`, as the drop to
 * Free does; `restoreTrialHeldPosts` puts them back once their account is
 * active again, which this also runs for the accounts it brings back.
 */
export async function chooseActiveAccounts(
  userId: string,
  keepIds: string[],
  nowMs: number = Date.now()
): Promise<ChooseActiveResult> {
  const keep = new Set(keepIds.filter((id) => typeof id === 'string' && id));
  if (keep.size === 0) throw new ChooseActiveRefusal('none_chosen', 'Choose at least one account to keep active.');

  const [limit, { live, paused }] = await Promise.all([pausingAccountLimit(userId), accountsByAge(userId)]);
  if (limit === null) {
    throw new ChooseActiveRefusal('no_account_limit', 'Your plan keeps every account active; there is nothing to choose.');
  }
  if (keep.size > limit) {
    throw new ChooseActiveRefusal(
      'too_many_accounts',
      `Your plan keeps ${limit} ${limit === 1 ? 'account' : 'accounts'} active. Choose up to ${limit}, or upgrade.`,
      limit
    );
  }
  const known = new Set([...live, ...paused].map((d) => d.id));
  if ([...keep].some((id) => !known.has(id))) {
    throw new ChooseActiveRefusal('unknown_account', 'One of the chosen accounts is not yours or is not connected.', limit);
  }

  const toPause = live.filter((d) => !keep.has(d.id));
  const toRestore = paused.filter((d) => keep.has(d.id));
  const workspaces = new Set<string>();
  const touch = (doc: FirebaseFirestore.QueryDocumentSnapshot) => {
    const ws = doc.data().workspaceId;
    if (typeof ws === 'string' && ws) workspaces.add(ws);
  };

  // Pause first, so the owner is never above the limit between the writes.
  for (const doc of toPause) {
    await doc.ref.update(pausedAccountBillingFields());
    touch(doc);
  }
  for (const doc of toRestore) {
    await doc.ref.update(unpausedAccountBillingFields());
    touch(doc);
  }

  const db = getAdminDb();
  // The MCP service caches account lists against this stamp.
  for (const ws of workspaces) {
    await db.collection('workspaces').doc(ws).update({ connectionsModifiedAt: Timestamp.now() });
  }

  const postsHeld = await holdScheduledPosts(userId, new Set(toPause.map((d) => d.id)), nowMs);
  let postsRestored = 0;
  if (toRestore.length > 0) {
    try {
      postsRestored = (await restoreTrialHeldPosts(userId, nowMs)).restored;
    } catch (error) {
      // The accounts are already swapped; a held post stays a draft the owner can schedule.
      await reportServerError(error, 'billing.choose_active.restore_posts', { distinctId: userId });
    }
  }

  await captureServer(userId, EVENTS.ACTIVE_ACCOUNTS_CHOSEN, {
    limit,
    kept: keep.size,
    paused: toPause.length,
    restored: toRestore.length,
    posts_held: postsHeld,
    posts_restored: postsRestored,
  });
  return { paused: toPause.length, restored: toRestore.length, postsHeld, postsRestored };
}

/** Scheduled posts on `accountIds` back to draft, marked to come back with the account. */
async function holdScheduledPosts(userId: string, accountIds: Set<string>, nowMs: number): Promise<number> {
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
    await reportServerError(firstError, 'billing.choose_active.hold_posts', { distinctId: userId, held });
  }
  return held;
}
