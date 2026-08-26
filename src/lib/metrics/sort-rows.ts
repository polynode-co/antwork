import { getPlatformDisplayName } from '@/lib/platform-utils';
import type { MetricCell } from './metric-model';
import type { PerformanceRow } from './performance';
import { UNATTRIBUTED } from './resolve-platform';

/**
 * Ordering for the post table.
 *
 * Here rather than in the component for the same reason `performance.ts` and
 * `trend.ts` are: it is data logic, the component only draws. It is also the
 * only way to test it — the table imports `lucide-react` and `next-intl`, which
 * the unit runner does not transform.
 */

/** Every column but the post text. Ranking posts by the alphabet answers nothing. */
export type SortKey = 'platform' | 'publishedAt' | 'impressions' | 'likes' | 'engagement' | 'rate';

export type SortDir = 'asc' | 'desc';

export interface Sort {
  key: SortKey;
  dir: SortDir;
}

/**
 * Which way a column opens on its first click.
 *
 * Numbers open at their largest and dates at their newest, because that is the
 * question being asked of them. Platform is a name, so it opens A-Z.
 */
export const DEFAULT_SORT_DIR: Record<SortKey, SortDir> = {
  platform: 'asc',
  publishedAt: 'desc',
  impressions: 'desc',
  likes: 'desc',
  engagement: 'desc',
  rate: 'desc',
};

/** Order rows by one column, leaving the input untouched. */
export function sortRows(rows: PerformanceRow[], sort: Sort): PerformanceRow[] {
  const sign = sort.dir === 'asc' ? 1 : -1;

  return [...rows].sort((a, b) => {
    const av = sortValue(a, sort.key);
    const bv = sortValue(b, sort.key);

    // Unrankable always sinks, in BOTH directions. Ascending would otherwise
    // open on a screen of dashes, which ranks nothing and buries every row the
    // reader came for.
    if (av === null && bv === null) return 0;
    if (av === null) return 1;
    if (bv === null) return -1;

    if (typeof av === 'string' && typeof bv === 'string') return sign * av.localeCompare(bv);
    return sign * ((av as number) - (bv as number));
  });
}

/**
 * The comparable value behind a column, or `null` where there is none.
 *
 * `null` is the whole point: an unsupported or unreadable cell has no rank, and
 * returning 0 for it would interleave dashes with real zeros — a measured 0 is
 * a fact about the post, "the platform never reports this" is not.
 */
export function sortValue(row: PerformanceRow, key: SortKey): number | string | null {
  switch (key) {
    case 'platform':
      // Unattributed is a residue rather than a platform, so it sinks like any
      // other unranked value instead of being filed under "U".
      return row.platform === UNATTRIBUTED ? null : getPlatformDisplayName(row.platform);
    case 'publishedAt':
      return row.publishedAt ? Date.parse(row.publishedAt) : null;
    case 'engagement':
      return row.engagement;
    case 'rate':
      return row.rate;
    default:
      return cellValue(row.metrics[key]);
  }
}

/** Only a measured cell has a value to rank. */
function cellValue(cell: MetricCell): number | null {
  return cell.state === 'measured' ? cell.value : null;
}
