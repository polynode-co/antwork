import type { SocialAccount } from '@/types/database';
import { staticFollowerReading } from '@/lib/platforms/followers';
import type { FollowerReason, FollowerState } from '@/lib/platforms/common/followers';

/**
 * Follower counts per account over a window, from `account_metric_snapshots`.
 * Read-only: nothing here calls a platform, so a page view never costs an X read.
 */

export interface FollowerPoint {
  date: string;
  followers: number;
}

/** One stored snapshot, as the read model needs it. */
export interface FollowerSnapshotRow {
  accountId: string;
  date: string;
  followers: number | null;
  approximate?: boolean;
  state: FollowerState;
  reason?: FollowerReason | null;
}

export interface FollowerAccountSeries {
  accountId: string;
  platform: SocialAccount['platform'];
  accountName: string;
  accountHandle: string;
  /**
   * `measured` when the window holds at least one count. Otherwise why not:
   * the latest snapshot's state, the platform's static reason, or
   * `not_collected` when the first daily snapshot has not run yet.
   */
  state: FollowerState | 'not_collected';
  reason?: FollowerReason;
  /** Last count in the window, and its day. */
  current: number | null;
  currentDate: string | null;
  /** First count in the window, and its day: the baseline for `change`. */
  start: number | null;
  startDate: string | null;
  /** current − start. Null with fewer than two counts. */
  change: number | null;
  /**
   * The first counted day, when it falls after the window's start: history is
   * shorter than the window, so `change` covers less than the range picked.
   */
  collectingSince: string | null;
  /** The platform rounds the count (YouTube). */
  approximate: boolean;
  points: FollowerPoint[];
}

/**
 * Summarise one account's snapshots (any order) for the window.
 * Pure, so the growth arithmetic is tested without Firestore.
 */
export function summariseFollowers(
  account: Pick<SocialAccount, 'id' | 'platform' | 'accountName' | 'accountHandle' | 'accountType'> & { ownerId?: string },
  rows: FollowerSnapshotRow[],
  window: { fromKey: string; toKey: string },
): FollowerAccountSeries {
  const inWindow = rows
    .filter((r) => r.date >= window.fromKey && r.date <= window.toKey)
    .sort((a, b) => a.date.localeCompare(b.date));
  const points: FollowerPoint[] = inWindow
    .filter((r) => r.state === 'measured' && typeof r.followers === 'number')
    .map((r) => ({ date: r.date, followers: r.followers as number }));

  const first = points[0];
  const last = points[points.length - 1];
  const latest = inWindow[inWindow.length - 1];

  let state: FollowerAccountSeries['state'] = 'measured';
  let reason: FollowerReason | undefined;
  if (!last) {
    const fixed = staticFollowerReading(account);
    if (latest && latest.state !== 'measured') {
      state = latest.state;
      reason = latest.reason ?? undefined;
    } else if (fixed && fixed.state !== 'measured') {
      state = fixed.state;
      reason = fixed.reason;
    } else {
      state = 'not_collected';
    }
  }

  return {
    accountId: account.id,
    platform: account.platform,
    accountName: account.accountName,
    accountHandle: account.accountHandle,
    state,
    ...(reason ? { reason } : {}),
    current: last?.followers ?? null,
    currentDate: last?.date ?? null,
    start: first?.followers ?? null,
    startDate: first?.date ?? null,
    change: first && last && points.length > 1 ? last.followers - first.followers : null,
    collectingSince: first && first.date > window.fromKey ? first.date : null,
    approximate: inWindow.some((r) => r.approximate === true),
    points,
  };
}
