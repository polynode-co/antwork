import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { log } from '@/lib/log';
import type { SocialAccount } from '@/types/database';
import { readFollowers } from '@/lib/platforms/followers';
import type { FollowerReading } from '@/lib/platforms/common/followers';

/**
 * One follower count per connected account per UTC day.
 *
 *   account_metric_snapshots/{accountId}_{YYYY-MM-DD}
 *     workspaceId, accountId, platform, date, followers (number | null),
 *     approximate?, state, reason (null when measured), fetchedAt
 *
 * Server-only (the rules' default deny, like `post_metric_snapshots`). A
 * state other than `measured` is written too, with `followers: null`, so a
 * reader can say WHY there is no number (permission not granted, hidden by the
 * owner, token expired) instead of showing an empty chart.
 *
 * Taken by the daily-rollup cron, once a day (X accounts once a week, see
 * `xFollowerWeekday`). Two things keep it to one read
 * per account per day, which matters for X (billed per read) and for Firestore
 * (one query for the whole run, not one per account):
 *
 *   - the deterministic id: a second run the same day writes the same doc
 *   - `alreadyTaken`: the run first lists today's snapshot ids and skips them,
 *     so a Cloud Scheduler retry after a timeout does not call X again
 */
export const ACCOUNT_SNAPSHOTS = 'account_metric_snapshots';

/** Concurrent platform reads. Small: these are one request each, and X bills. */
const CONCURRENCY = 4;

export function followerSnapshotId(accountId: string, date: string): string {
  return `${accountId}_${date}`;
}

/** Tokens the health cron already found dead; reading them only costs a 401. */
const DEAD_TOKEN_STATES = new Set(['expired', 'needs_reconnection']);

/**
 * The UTC weekday (0-6) an X account's follower count is read on.
 *
 * X bills a user read ($0.010), so a daily read cost $0.30 per X account per
 * month whether it posted or not (every X account). Weekly is enough
 * for a follower chart, which books a multi-day gap on the day it is observed
 * (`account-series.ts`). Spread by account id, so a run reads about a seventh
 * of the X accounts instead of all of them on one day.
 */
export function xFollowerWeekday(accountId: string): number {
  let hash = 0;
  for (let i = 0; i < accountId.length; i++) hash = (hash * 31 + accountId.charCodeAt(i)) >>> 0;
  return hash % 7;
}

/**
 * The accounts to read today: active, with a token the health cron has not
 * given up on, not snapshotted yet today, and for X only on its weekday.
 */
export function accountsDueForSnapshot(
  accounts: SocialAccount[],
  alreadyTaken: Set<string>,
  date: string,
): { due: SocialAccount[]; skipped: Record<string, number> } {
  const due: SocialAccount[] = [];
  const skipped: Record<string, number> = {};
  const skip = (reason: string) => (skipped[reason] = (skipped[reason] ?? 0) + 1);
  for (const account of accounts) {
    // An account parked on an unpaid checkout is `isActive: false` too.
    if (!account.isActive) skip('inactive');
    else if (account.tokenHealthStatus && DEAD_TOKEN_STATES.has(account.tokenHealthStatus)) skip('token_dead');
    else if (alreadyTaken.has(followerSnapshotId(account.id, date))) skip('already_taken');
    else if (account.platform === 'x' && xFollowerWeekday(account.id) !== new Date(`${date}T00:00:00Z`).getUTCDay()) skip('x_weekly');
    else due.push(account);
  }
  return { due, skipped };
}

/** The Firestore document for one reading. */
export function snapshotDoc(account: SocialAccount, date: string, reading: FollowerReading, at: Date) {
  return {
    workspaceId: account.workspaceId,
    accountId: account.id,
    platform: account.platform,
    date,
    followers: reading.state === 'measured' ? reading.followers : null,
    ...(reading.state === 'measured' && reading.approximate ? { approximate: true } : {}),
    state: reading.state,
    reason: reading.state === 'measured' ? null : reading.reason,
    fetchedAt: Timestamp.fromDate(at),
  };
}

export interface FollowerSnapshotRun {
  date: string;
  accounts: number;
  written: number;
  skipped: Record<string, number>;
  /** `platform:state` (and `:reason` when not measured), bounded keys only. */
  outcomes: Record<string, number>;
}

export async function takeFollowerSnapshots(now: Date = new Date()): Promise<FollowerSnapshotRun> {
  const db = getAdminDb();
  const date = now.toISOString().split('T')[0];

  const [accountsSnap, takenSnap] = await Promise.all([
    db.collection('social_accounts').where('isActive', '==', true).get(),
    // Usually empty (one read). Ids only; the documents are not needed.
    db.collection(ACCOUNT_SNAPSHOTS).where('date', '==', date).select().get(),
  ]);

  const accounts = accountsSnap.docs.map((doc) => {
    const data = doc.data();
    return {
      id: doc.id,
      ...data,
      connectedAt: data.connectedAt?.toDate?.(),
      lastSyncAt: data.lastSyncAt?.toDate?.(),
      expiresAt: data.expiresAt?.toDate?.(),
      lastHealthCheckAt: data.lastHealthCheckAt?.toDate?.(),
    } as SocialAccount;
  });
  const taken = new Set(takenSnap.docs.map((d) => d.id));
  const { due, skipped } = accountsDueForSnapshot(accounts, taken, date);

  const outcomes: Record<string, number> = {};
  let written = 0;
  let cursor = 0;
  const worker = async () => {
    while (cursor < due.length) {
      const account = due[cursor++];
      const reading = await readFollowers(account);
      const key =
        reading.state === 'measured'
          ? `${account.platform}:measured`
          : `${account.platform}:${reading.state}:${reading.reason}`;
      outcomes[key] = (outcomes[key] ?? 0) + 1;
      try {
        await db
          .collection(ACCOUNT_SNAPSHOTS)
          .doc(followerSnapshotId(account.id, date))
          .set(snapshotDoc(account, date, reading, new Date()));
        written++;
      } catch (error) {
        // error-reporting: log-only — one account's write; the run reports a
        // whole-run failure itself (see daily-rollup), and tomorrow writes again
        console.warn(`[followers] snapshot write failed for ${account.id}:`, error);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, due.length) }, worker));

  const run: FollowerSnapshotRun = { date, accounts: accounts.length, written, skipped, outcomes };
  log.info('follower snapshots taken', { event: 'follower_snapshots_completed', job: 'follower_snapshots', ...run });
  return run;
}
