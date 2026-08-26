import { getAdminDb } from '@/lib/firebase-admin';
import type { CumulativeMetricField } from '@/lib/platforms/common/metrics-fetch';
import type { PlatformMetrics, ScheduledPost, SocialAccount } from '@/types/database';
import { buildMetricCells } from './build-cells';
import { capabilityVariantFor, reachBasisFor } from './capabilities';
import {
  ENGAGEMENT_FIELDS,
  isSummable,
  sumCells,
  supportsRate,
  type MetricCell,
  type ReachBasis,
} from './metric-model';
import { expandPostPlatforms, UNATTRIBUTED } from './resolve-platform';

const adminDb = getAdminDb();

export interface PerformanceRow {
  postId: string;
  platform: string;
  text: string;
  publishedAt: string | null;
  accountId?: string;
  campaignId?: string;
  metrics: Record<CumulativeMetricField, MetricCell>;
  /** likes + comments + shares, null when none of the three was measured. */
  engagement: number | null;
  /** Only where the denominator supports one. See `supportsRate`. */
  rate: number | null;
  degraded: CumulativeMetricField[];
}

export interface PlatformSummary {
  platform: string;
  postCount: number;
  reachBasis?: ReachBasis;
  /** Totals over `measured` cells only. `null` where nothing was measurable. */
  totals: Partial<Record<CumulativeMetricField, number | null>>;
  engagement: number | null;
  rate: number | null;
  /** Cells left out of the totals because they were unreadable or unsupported. */
  skipped: number;
  /** Oldest `fetchedAt` contributing, so a card can say how current it is. */
  asOf: string | null;
}

export interface WorkspacePerformance {
  window: { from: string; to: string };
  platforms: PlatformSummary[];
  rows: PerformanceRow[];
  rowCount: number;
  /** How many rows carry at least one carried-forward counter. */
  degradedRows: number;
}

export interface PerformanceQuery {
  from: Date;
  to: Date;
  platform?: string;
  limit?: number;
}

/**
 * Everything the analytics page and the MCP `get_performance` tool report.
 *
 * One implementation, two callers — today the web page reads `daily_metrics`
 * deltas while the MCP tool reads lifetime `platformMetrics` of the 50 most
 * recent posts, so the same question has two answers depending on where it is
 * asked. Neither is wrong on its own; they simply measure different things
 * under the same field names.
 *
 * The window selects POSTS BY `publishedAt`, and every number is that post's
 * lifetime total as of its last successful read. That is a deliberate change of
 * meaning from the daily rollup, and it buys three things the rollup cannot:
 * the figures match what the user sees when they open the post on LinkedIn,
 * the cards sum over exactly the rows the table lists, and nothing depends on a
 * cron that is a day behind, lumpy by refresh tier, and blank past 30 days.
 */
export async function buildWorkspacePerformance(
  workspaceId: string,
  query: PerformanceQuery,
): Promise<WorkspacePerformance> {
  const limit = Math.min(Math.max(query.limit ?? 200, 1), 500);

  // Needs the (workspaceId, status, publishedAt DESC) composite index. At
  // collection scope a missing composite errors; at group scope it returns
  // zero rows silently, which is why this is deliberately a collection query.
  const snapshot = await adminDb
    .collection('posts')
    .where('workspaceId', '==', workspaceId)
    .where('status', '==', 'published')
    .where('publishedAt', '>=', query.from)
    .where('publishedAt', '<=', query.to)
    .orderBy('publishedAt', 'desc')
    .limit(limit)
    .get();

  const accountsSnapshot = await adminDb
    .collection('social_accounts')
    .where('workspaceId', '==', workspaceId)
    .get();

  const accounts = accountsSnapshot.docs.map((d) => ({
    id: d.id,
    ...(d.data() as Omit<SocialAccount, 'id'>),
  }));

  const rows: PerformanceRow[] = [];

  for (const doc of snapshot.docs) {
    const post = { id: doc.id, ...(doc.data() as Omit<ScheduledPost, 'id'>) };
    // Soft-deleted posts keep their metrics_history for the rollup but must not
    // appear in a report.
    if (post.deletedAt) continue;

    for (const platform of expandPostPlatforms(post, accounts)) {
      const stored = post.platformMetrics?.[platform as keyof NonNullable<ScheduledPost['platformMetrics']>] as
        | PlatformMetrics
        | undefined;

      const account = accounts.find((a) => a.id === post.accountId);
      const variant =
        platform === UNATTRIBUTED
          ? undefined
          : capabilityVariantFor(platform, account, {
              impressions: stored?.metrics?.impressions,
              reach: stored?.metrics?.reach,
              basis: stored?.basis,
            });

      const metrics = buildMetricCells(platform, stored, variant);
      const engagement = sumCells(ENGAGEMENT_FIELDS.map((f) => metrics[f])).total;
      const reach = metrics.impressions;

      rows.push({
        postId: post.id,
        platform,
        text: post.content?.text ?? '',
        publishedAt: toIso(post.publishedAt),
        accountId: post.accountId,
        campaignId: post.campaignId,
        metrics,
        engagement,
        rate: rateFor(engagement, reach),
        degraded: stored?.degradedFields ?? [],
      });
    }
  }

  const filtered = query.platform ? rows.filter((r) => r.platform === query.platform) : rows;

  return {
    window: { from: query.from.toISOString(), to: query.to.toISOString() },
    platforms: summarise(filtered),
    rows: filtered,
    rowCount: filtered.length,
    degradedRows: filtered.filter((r) => r.degraded.length > 0).length,
  };
}

/**
 * Per-platform summaries. Deliberately no workspace-wide total.
 *
 * Summing a LinkedIn impression, a TikTok view and a Facebook reach produces a
 * number with no unit, and it was the denominator of the headline engagement
 * rate. There is no cross-platform figure on the page any more except the post
 * count, which is the one thing that genuinely adds up.
 */
function summarise(rows: PerformanceRow[]): PlatformSummary[] {
  const byPlatform = new Map<string, PerformanceRow[]>();
  for (const row of rows) {
    const list = byPlatform.get(row.platform) ?? [];
    list.push(row);
    byPlatform.set(row.platform, list);
  }

  const summaries: PlatformSummary[] = [];

  for (const [platform, platformRows] of byPlatform) {
    const totals: PlatformSummary['totals'] = {};
    let skipped = 0;

    for (const field of Object.keys(platformRows[0].metrics) as CumulativeMetricField[]) {
      const { total, skipped: s } = sumCells(platformRows.map((r) => r.metrics[field]));
      totals[field] = total;
      skipped += s;
    }

    const engagement = sumCells(
      platformRows.flatMap((r) => ENGAGEMENT_FIELDS.map((f) => r.metrics[f])),
    ).total;

    const asOfValues = platformRows
      .map((r) => r.metrics.impressions.asOf)
      .filter((v): v is string => Boolean(v))
      .sort();

    const basis = platform === UNATTRIBUTED ? undefined : reachBasisFor(platform);

    summaries.push({
      platform,
      postCount: new Set(platformRows.map((r) => r.postId)).size,
      reachBasis: basis,
      totals,
      engagement,
      rate: supportsRate(basis) ? ratio(engagement, totals.impressions ?? null) : null,
      skipped,
      asOf: asOfValues[0] ?? null,
    });
  }

  // Biggest first, but `unattributed` always last — it is a residue, not a
  // platform, and it should never head the list.
  return summaries.sort((a, b) => {
    if (a.platform === UNATTRIBUTED) return 1;
    if (b.platform === UNATTRIBUTED) return -1;
    return b.postCount - a.postCount;
  });
}

/** A rate only where the denominator was measured AND means something. */
function rateFor(engagement: number | null, reach: MetricCell): number | null {
  if (!isSummable(reach) || !supportsRate(reach.basis)) return null;
  return ratio(engagement, reach.value);
}

function ratio(numerator: number | null, denominator: number | null): number | null {
  if (numerator == null || denominator == null || denominator === 0) return null;
  return Math.round((numerator / denominator) * 1000) / 10;
}

function toIso(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && value !== null && 'toDate' in value) {
    const d = (value as { toDate: () => Date }).toDate();
    return d instanceof Date ? d.toISOString() : null;
  }
  return null;
}
