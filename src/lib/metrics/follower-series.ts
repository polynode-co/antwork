import { getAdminDb } from '@/lib/firebase-admin';
import type { SocialAccount } from '@/types/database';
import { staticFollowerReading } from '@/lib/platforms/followers';
import type { FollowerReason, FollowerState } from '@/lib/platforms/common/followers';
import { ACCOUNT_SNAPSHOTS } from './follower-snapshots';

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

/**
 * Cached per (workspace, window, account) for an hour in this instance's
 * memory. A snapshot is written once a day, and the page refetches on every
 * filter change; each uncached load costs accounts × days reads.
 */
const CACHE_TTL_MS = 60 * 60 * 1000;
const CACHE_MAX = 300;
const cache = new Map<string, { at: number; value: FollowerAccountSeries[] }>();

export async function loadFollowerSeries(
  workspaceId: string,
  window: { fromKey: string; toKey: string },
  filters: { platform?: string; accountId?: string } = {},
): Promise<FollowerAccountSeries[]> {
  const key = `${workspaceId}:${window.fromKey}:${window.toKey}:${filters.platform ?? ''}:${filters.accountId ?? ''}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value;

  const db = getAdminDb();
  const accountsSnap = await db
    .collection('social_accounts')
    .where('workspaceId', '==', workspaceId)
    .where('isActive', '==', true)
    .get();
  const accounts = accountsSnap.docs
    .map((doc) => ({ id: doc.id, ...doc.data() }) as SocialAccount)
    .filter((a) => !filters.accountId || a.id === filters.accountId)
    .filter((a) => filters.accountId || !filters.platform || a.platform === filters.platform);
  if (accounts.length === 0) return [];

  // One account: query by it (served by accountId+date). Otherwise one query
  // for the workspace (workspaceId+date) rather than one per account.
  const base = db.collection(ACCOUNT_SNAPSHOTS);
  const query =
    accounts.length === 1
      ? base.where('accountId', '==', accounts[0].id)
      : base.where('workspaceId', '==', workspaceId);
  const snap = await query.where('date', '>=', window.fromKey).where('date', '<=', window.toKey).get();

  const byAccount = new Map<string, FollowerSnapshotRow[]>();
  for (const doc of snap.docs) {
    const row = doc.data() as FollowerSnapshotRow;
    if (!row.accountId) continue;
    const list = byAccount.get(row.accountId) ?? [];
    list.push(row);
    byAccount.set(row.accountId, list);
  }

  const value = accounts
    .map((account) => summariseFollowers(account, byAccount.get(account.id) ?? [], window))
    .sort((a, b) => (b.current ?? -1) - (a.current ?? -1));

  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
  cache.set(key, { at: Date.now(), value });
  return value;
}
