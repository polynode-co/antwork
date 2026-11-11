import type { MetricCell } from '@/lib/metrics/metric-model';
import { notMeasured } from '@/lib/metrics/analytics-overview';
import type { WorkspacePerformance } from '@/lib/metrics/performance-core';

/**
 * A TikTok token without `video.list` in words, for the MCP answers.
 *
 * An account connected before the connect asked for `video.list`
 * (`tiktok-scopes.ts`) reads as `tiktok:basic`, so every engagement cell is
 * `unsupported` / `requires_elevated_scope`. The analytics page shows the
 * `tiktokScope` gap (`notMeasured`), but `get_performance` and `get_post`
 * returned only the null cells, and on 2026-11-11 an AI could not tell its
 * user what to do and filed a report (#2702). Reconnecting TikTok grants it.
 */
export const TIKTOK_SCOPE_REASON = 'tiktok_video_stats_not_granted';

const MESSAGE =
  'This TikTok account was connected before Antwork could read video stats, so its likes, comments, shares and ' +
  'views read null (requires_elevated_scope). It is not a broken token: reconnecting TikTok in Antwork grants ' +
  'the stats, and the numbers appear at the next metrics read.';

export interface TiktokScopeGap {
  accountId: string;
  platform: 'tiktok';
  accountName: string;
  reason: typeof TIKTOK_SCOPE_REASON;
  fields: string[];
  message: string;
}

/** The TikTok accounts in a performance report whose read cells need `video.list`, the web's `tiktokScope` gaps. */
export function tiktokScopeGaps(report: Pick<WorkspacePerformance, 'accounts' | 'rows'>): TiktokScopeGap[] {
  const names = new Map(report.accounts.map((a) => [a.id, a.name]));
  return notMeasured(report.accounts, report.rows, new Map())
    .filter((gap) => gap.kind === 'tiktokScope')
    .map((gap) => ({
      accountId: gap.accountId,
      platform: 'tiktok' as const,
      accountName: names.get(gap.accountId) ?? '',
      reason: TIKTOK_SCOPE_REASON,
      fields: gap.fields,
      message: MESSAGE,
    }));
}

/** The next step the answer gives with the gaps: the reconnect link when there is one. */
export function tiktokScopeNextStep(reconnectUrl: string | null | undefined): string {
  return reconnectUrl
    ? 'Tell the user their TikTok stats need a reconnect, give them reconnectUrl (it reconnects the same account), ' +
        'and ask them to say when they are done.'
    : 'Tell the user their TikTok stats need a reconnect; get_connection_urls returns the TikTok link.';
}

/** For one post's cells (`get_post`): the hint when a read TikTok post's cells need `video.list`, else null. */
export function tiktokPostScopeHint(cells: { platform: string; metrics: Record<string, MetricCell>; fetchedAt: string | null }) {
  if (cells.platform !== 'tiktok' || !cells.fetchedAt) return null;
  const fields = Object.entries(cells.metrics)
    .filter(([, cell]) => cell.state === 'unsupported' && cell.reason === 'requires_elevated_scope')
    .map(([field]) => field);
  if (!fields.length) return null;
  return { reason: TIKTOK_SCOPE_REASON, fields, message: MESSAGE, nextStep: tiktokScopeNextStep(null) };
}
