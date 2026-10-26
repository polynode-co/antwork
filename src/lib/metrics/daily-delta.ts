import { CUMULATIVE_METRIC_FIELDS, type CumulativeMetricField } from '@/lib/platforms/common/metrics-fetch';
import type { PostMetrics } from '@/types/database';

type OptionalField = Exclude<CumulativeMetricField, 'likes' | 'comments' | 'shares' | 'impressions'>;

/**
 * Every counter beyond the four `PostMetrics` requires. Present on a day's
 * delta only when the platform reported it, so an absent key stays a fact
 * ("not reported") rather than becoming a 0.
 */
export const OPTIONAL_METRIC_FIELDS: readonly OptionalField[] = CUMULATIVE_METRIC_FIELDS.filter(
  (f): f is OptionalField => f !== 'likes' && f !== 'comments' && f !== 'shares' && f !== 'impressions',
);

/**
 * What one post earned on one platform between two cumulative snapshots.
 *
 * Pure, and the most load-bearing arithmetic in the rollup, so it lives here
 * where it can be tested rather than inside the route.
 *
 * `baseline` is the earlier snapshot, or `undefined` for a genuinely new post
 * whose whole value is its first day.
 *
 * Two fields contribute 0 instead of a difference:
 *   - `rebased` ones, which changed meaning since the baseline (Instagram's
 *     `impressions` becoming `views`), so the two numbers are not one quantity.
 *   - an optional field present today and ABSENT from an existing baseline: a
 *     counter first collected after the post was published (link clicks,
 *     follows), whose first value is its lifetime. The refresh flags those
 *     rebased; this is the backstop for a snapshot written before it did.
 */
export function dailyDelta(
  today: PostMetrics,
  baseline: PostMetrics | undefined,
  rebased: ReadonlySet<string> = new Set(),
): PostMetrics {
  const prev = baseline ?? ({} as Partial<PostMetrics>);
  const newToBaseline = (field: CumulativeMetricField): boolean =>
    baseline !== undefined &&
    (OPTIONAL_METRIC_FIELDS as readonly string[]).includes(field) &&
    baseline[field] == null;
  const diff = (field: CumulativeMetricField): number =>
    rebased.has(field) || newToBaseline(field)
      ? 0
      : Math.max(0, ((today[field] ?? 0) as number) - ((prev[field] ?? 0) as number));

  const delta: PostMetrics = {
    likes: diff('likes'),
    comments: diff('comments'),
    shares: diff('shares'),
    impressions: diff('impressions'),
  };
  for (const field of OPTIONAL_METRIC_FIELDS) {
    if (today[field] != null) delta[field] = diff(field);
  }
  return delta;
}
