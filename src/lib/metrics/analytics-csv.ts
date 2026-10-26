import type { PerformanceRow } from './performance';

/**
 * The analytics window as a CSV.
 *
 * A dash, never a zero, for anything a platform could not report — the same
 * rule the cards follow. Writing 0 into a spreadsheet is worse than writing it
 * on screen, because the sheet will happily average it.
 */

const COLUMNS = [
  'published_at',
  'platform',
  'text',
  'impressions',
  'likes',
  'comments',
  'shares',
  'engagement',
  'engagement_rate',
  // Appended, so a sheet built on the columns above keeps working.
  'reach',
  'saves',
  'clicks',
  'link_clicks',
  'profile_visits',
  'follows',
  'bookmarks',
  'watch_time_seconds',
  'avg_watch_time_seconds',
  // Appended for the per-account table: what kind of post, and from where.
  'format',
  'account',
] as const;

/**
 * Quote a field for CSV.
 *
 * Escapes the separator, quotes and newlines — a post body contains all three
 * routinely, and an unescaped one silently shifts every later column on that
 * row into the wrong header.
 *
 * The leading apostrophe guard is for formula injection: a cell opening with
 * `=`, `+`, `-` or `@` is executed by Excel and Sheets on open, and post text
 * is attacker-controllable in the sense that anyone can put it in a caption.
 */
export function csvField(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  const raw = String(value);
  const guarded = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${guarded.replace(/"/g, '""')}"`;
}

function measured(cell: { state?: string; value?: unknown } | undefined): number | null {
  return cell?.state === 'measured' && typeof cell.value === 'number' ? cell.value : null;
}

/**
 * `accountLabel` names the account a row was published from (its handle);
 * rows without one, or without a resolver, leave the column empty.
 */
export function buildAnalyticsCsv(
  rows: PerformanceRow[],
  accountLabel: (accountId: string) => string | undefined = () => undefined,
): string {
  const lines = [COLUMNS.join(',')];

  for (const row of rows) {
    const impressions = measured(row.metrics.impressions) ?? measured(row.metrics.reach);
    lines.push(
      [
        csvField(row.publishedAt ?? ''),
        csvField(row.platform),
        csvField(row.text),
        csvField(impressions),
        csvField(measured(row.metrics.likes)),
        csvField(measured(row.metrics.comments)),
        csvField(measured(row.metrics.shares)),
        csvField(row.engagement),
        csvField(row.rate === null ? null : row.rate.toFixed(2)),
        csvField(measured(row.metrics.reach)),
        csvField(measured(row.metrics.saves)),
        csvField(measured(row.metrics.clicks)),
        csvField(measured(row.metrics.linkClicks)),
        csvField(measured(row.metrics.profileVisits)),
        csvField(measured(row.metrics.follows)),
        csvField(measured(row.metrics.bookmarks)),
        csvField(measured(row.metrics.watchTimeSeconds)),
        csvField(row.avgWatchTimeSeconds ?? null),
        csvField(row.format ?? null),
        csvField(row.accountId ? (accountLabel(row.accountId) ?? null) : null),
      ].join(',')
    );
  }

  return lines.join('\n');
}

export function csvFilename(window: { from: string; to: string }, account?: string): string {
  const day = (iso: string) => iso.slice(0, 10);
  const who = account ? `-${account.replace(/[^a-z0-9._-]+/gi, '').toLowerCase()}` : '';
  return `antwork-analytics${who}-${day(window.from)}-to-${day(window.to)}.csv`;
}
