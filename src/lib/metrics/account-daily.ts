import { getAdminDb } from '@/lib/firebase-admin'
import { addDays } from '@/lib/platforms/common/daily'
import { accumulateDeltas, BASELINE_LOOKBACK_DAYS, type SnapshotReading } from './account-series'

type Row = Record<string, unknown>

/** The `daily` metric columns (`ENGAGEMENT_HISTORY_FIELDS` less date, platform and the flags). */
const METRIC_COLUMNS = [
  'likes', 'comments', 'shares', 'impressions',
  'reach', 'saves', 'clicks', 'bookmarks', 'linkClicks', 'profileVisits', 'follows', 'watchTimeSeconds',
] as const

export interface AccountDaily {
  rows: Row[]
  changeTotals: Record<string, Record<string, number>>
}

/**
 * `get_performance(account_id=...)`'s `daily` table for one account.
 *
 * The daily rollup is per platform, so the table narrowed to an account used to
 * be its whole platform: a workspace with three LinkedIn accounts got all three
 * summed under the one it asked for (#2892). When another account has posts on
 * the same platform in the window, the account's own days are built here from
 * its posts' snapshots, by the rules the analytics page's per-account charts use
 * (`accumulateDeltas`). Same columns and dates as the platform rows; a day with
 * no reading of the account's posts is null.
 *
 * Null when the platform rows are already this account's alone (no other
 * account's post on that platform in the window): the caller keeps them.
 */
export async function accountDailyRows(
  workspaceId: string,
  account: { id: string; platform: string },
  platformRows: Row[],
): Promise<AccountDaily | null> {
  const dates = platformRows.map((r) => r.date as string).filter(Boolean).sort()
  if (dates.length === 0) return null
  const fromKey = dates[0]
  const toKey = dates[dates.length - 1]

  // The analytics page's query shape, so the existing (workspaceId, date) index serves it.
  const snap = await getAdminDb()
    .collection('post_metric_snapshots')
    .where('workspaceId', '==', workspaceId)
    .where('date', '>=', addDays(fromKey, -BASELINE_LOOKBACK_DAYS))
    .where('date', '<=', toKey)
    .orderBy('date', 'asc')
    .get()
  const onPlatform = snap.docs
    .map((d) => d.data() as SnapshotReading)
    .filter((r) => r.platform === account.platform && r.isBoundPlatform !== false)
  const shared = onPlatform.some((r) => r.accountId && r.accountId !== account.id && (r.date ?? '') >= fromKey)
  if (!shared) return null

  const mine = onPlatform.filter((r) => r.accountId === account.id)
  const fields = accumulateDeltas(mine, fromKey).get(account.id)
  const flagsByDate = new Map<string, Set<string>>()
  for (const r of mine) {
    if (!r.date || r.date < fromKey) continue
    const flags = [...(r.degradedFields ?? []), ...(r.rebasedFields ?? [])]
    if (!flags.length) continue
    const set = flagsByDate.get(r.date) ?? new Set<string>()
    flags.forEach((f) => set.add(f))
    flagsByDate.set(r.date, set)
  }

  // The core four always, the optional counters once measured: the rollup's shape.
  const totals: Record<string, number> = { likes: 0, comments: 0, shares: 0, impressions: 0 }
  const rows = platformRows.map((row) => {
    const date = row.date as string
    const withheld = new Set(String(row.awaitingPermission ?? '').split(',').map((s) => s.trim()).filter(Boolean))
    const cells: Row = {}
    for (const f of METRIC_COLUMNS) {
      const v = withheld.has(f) ? undefined : fields?.get(f)?.get(date)
      cells[f] = typeof v === 'number' ? v : null
      if (typeof v === 'number') totals[f] = (totals[f] ?? 0) + v
    }
    const flags = [...(flagsByDate.get(date) ?? [])].filter((f) => !withheld.has(f)).sort()
    return { ...row, ...cells, degraded: flags.length ? flags.join(', ') : null }
  })
  return { rows, changeTotals: { [account.platform]: totals } }
}
