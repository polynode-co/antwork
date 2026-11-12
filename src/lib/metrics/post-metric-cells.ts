import { getAdminDb } from '@/lib/firebase-admin';
import { buildMetricCells } from '@/lib/metrics/build-cells';
import { capabilityVariantFor } from '@/lib/metrics/capabilities';
import type { MetricCell } from '@/lib/metrics/metric-model';
import type { PlatformMetrics, SocialAccount } from '@/types/database';

export interface PostMetricCells {
  postId: string;
  platform: string;
  metrics: Record<string, MetricCell>;
  fetchedAt: string | null;
}

/**
 * One post's engagement as `MetricCell`s: `buildMetricCells` on its bound
 * platform's stored row, with the capability variant derived from the account
 * and from what the read returned (the same way the performance report
 * derives it). Null for a post bound to no platform.
 *
 * Behind the internal `post-metrics` route and MCP `get_post` (`post-read`).
 */
export async function postMetricCells(
  postId: string,
  post: { platform?: unknown; accountId?: unknown; platformMetrics?: unknown },
): Promise<PostMetricCells | null> {
  const platform = typeof post.platform === 'string' ? post.platform : '';
  if (!platform) return null;

  const stored = ((post.platformMetrics ?? {}) as Record<string, PlatformMetrics | undefined>)[platform];

  let account: SocialAccount | undefined;
  if (typeof post.accountId === 'string' && post.accountId) {
    const accountDoc = await getAdminDb().collection('social_accounts').doc(post.accountId).get();
    if (accountDoc.exists) {
      account = { id: accountDoc.id, ...(accountDoc.data() as Omit<SocialAccount, 'id'>) };
    }
  }

  const variant = capabilityVariantFor(platform, account, {
    impressions: stored?.metrics?.impressions,
    reach: stored?.metrics?.reach,
    watchTimeSeconds: stored?.metrics?.watchTimeSeconds,
    comments: stored?.metrics?.comments,
    basis: stored?.basis,
    degradedFields: stored?.degradedFields,
  });

  return {
    postId,
    platform,
    metrics: buildMetricCells(platform, stored, variant),
    fetchedAt: toIso(stored?.fetchedAt),
  };
}

function toIso(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object' && 'toDate' in (value as object)) {
    return (value as { toDate(): Date }).toDate().toISOString();
  }
  return typeof value === 'string' ? value : null;
}
