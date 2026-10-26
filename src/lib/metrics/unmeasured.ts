import type { CumulativeMetricField } from '@/lib/platforms/common/metrics-fetch';
import { UNMEASURED_RETRY_PLATFORMS } from './refresh-cadence';

/**
 * "This field has never been measured", as opposed to "the last read failed".
 *
 * Both are recorded the same way, as a field in `degradedFields`, because
 * `applyMonotonicGuard` cannot tell them apart. The difference is the value it
 * carried forward: a failed read carries the last real number, while a field the
 * platform has never released carries the placeholder 0. Only Instagram and
 * Threads have such fields: Meta withholds views, reach, saves and shares from a
 * token without the insights permission, and posts not read since it was
 * granted keep the placeholder.
 *
 * Shown as a stale 0, that read as "nobody saw your post". It is a fact about
 * the platform's permission, not about the post.
 *
 * No `firebase-admin` import: the browser builds cells with this too.
 */
interface StoredRow {
  metrics?: Partial<Record<CumulativeMetricField, number>>;
  degradedFields?: readonly CumulativeMetricField[] | null;
}

export function isNeverMeasured(
  platform: string | undefined | null,
  field: CumulativeMetricField,
  stored: StoredRow | undefined | null,
): boolean {
  if (!platform || !UNMEASURED_RETRY_PLATFORMS.includes(platform)) return false;
  if (!stored?.degradedFields?.includes(field)) return false;
  return (stored.metrics?.[field] ?? 0) === 0;
}

/** Whether the post's bound platform still has a field it has never measured. */
export function hasUnmeasuredField(post: {
  platform?: string | null;
  platformMetrics?: Partial<Record<string, unknown>> | null;
}): boolean {
  const platform = post.platform;
  if (!platform) return false;
  const stored = post.platformMetrics?.[platform] as StoredRow | undefined;
  return (stored?.degradedFields ?? []).some((f) => isNeverMeasured(platform, f, stored));
}
