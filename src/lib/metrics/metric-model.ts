import type { CumulativeMetricField } from '@/lib/platforms/common/metrics-fetch';

/**
 * What a reach-family number actually counts.
 *
 * Eight platforms write into one `impressions` field and mean five different
 * things by it. `PostMetrics.impressions` is even commented `// views`, which
 * is an admission rather than a definition. Until this existed the analytics
 * page summed all of them into one figure and then divided engagement by it.
 *
 *   impressions  times the post was rendered.        LinkedIn (both account
 *                Can exceed the audience size.       types); X, but only when
 *                                                    `non_public_metrics` is
 *                                                    granted.
 *   views        times someone watched or opened     Threads, YouTube, TikTok,
 *                it. Not the same denominator.       Instagram (post-fix).
 *   reach        distinct people. Strictly ≤         Facebook page posts.
 *                impressions for the same post.
 *   reach_30d    reach over a rolling 30-day         Pinterest.
 *                window, so it DECREASES as a pin
 *                ages. Not a lifetime counter at
 *                all — see the note below.
 *
 * `reach_30d` is the one that breaks arithmetic rather than just comparison.
 * `applyMonotonicGuard` freezes a decreasing counter at its running maximum, so
 * an ageing pin's value sticks and every later daily delta is 0. Storing a
 * windowed metric in a field the rollup treats as cumulative is a category
 * error; naming it is the first step to not summing it.
 */
export type ReachBasis = 'impressions' | 'views' | 'reach' | 'reach_30d';

/**
 * Why a platform cannot give us a number.
 *
 * Distinct from "we tried and failed" (`unreadable`). These are permanent
 * properties of the platform's API, so the UI can say *why* instead of showing
 * a zero and letting the reader assume nobody engaged.
 */
export type UnsupportedReason =
  /** The API has no such field. Pinterest likes, YouTube shares, Facebook comments. */
  | 'not_exposed_by_api'
  /** The field exists but this token lacks the scope. X impressions without `non_public_metrics`. */
  | 'requires_elevated_scope'
  /** Exists for other post types but not this one. Instagram insights on a story. */
  | 'not_available_for_type';

/**
 * How a single number came to be on screen — or why it isn't.
 *
 * This is the unit the API returns and the only shape `MetricTile` renders.
 * `value: null` is the sole path to a `—`, which is what makes "no component
 * can render a fake zero" enforceable rather than a convention. Every existing
 * structural zero in the fetchers (Facebook comments, Pinterest likes, LinkedIn
 * personal clicks) becomes `state: 'unsupported'` and disappears from the
 * arithmetic instead of dragging an average down.
 */
export interface MetricCell {
  /** `null` whenever `state !== 'measured'`. Never 0 as a stand-in for unknown. */
  value: number | null;
  state: MetricState;
  /** Only on reach-family cells. Decides the label and whether a rate is meaningful. */
  basis?: ReachBasis;
  /** Only when `state === 'unsupported'`. */
  reason?: UnsupportedReason;
  /**
   * When the underlying counter was last read, ISO. On an `unreadable` cell
   * this is the age of the carried-forward value, which is the thing a reader
   * needs in order to distrust it appropriately.
   */
  asOf?: string;
}

export type MetricState =
  /** Read from the platform. `value` is a real number. */
  | 'measured'
  /** The platform does not report it. See `reason`. */
  | 'unsupported'
  /**
   * We tried and could not establish it, so `applyMonotonicGuard` carried the
   * previous value forward. Sourced from `platformMetrics.<p>.degradedFields`,
   * which has been written to Firestore all along and read by nothing.
   */
  | 'unreadable'
  /** No successful read yet — a new post, or one past the 30-day refresh horizon. */
  | 'never_fetched'
  /**
   * The platform has not released this field to Antwork yet: Instagram and
   * Threads views, reach, saves and shares on a token without the insights
   * permission. Unlike `unreadable` there is no earlier real reading, so
   * `value` is null rather than the placeholder 0 the guard stored. See
   * `isNeverMeasured`.
   */
  | 'awaiting_permission';

/** A measured number. */
export function measured(
  value: number,
  opts: { basis?: ReachBasis; asOf?: string } = {},
): MetricCell {
  return { value, state: 'measured', ...opts };
}

/** The platform has no such field. Renders `—` with a reason. */
export function unsupported(reason: UnsupportedReason): MetricCell {
  return { value: null, state: 'unsupported', reason };
}

/**
 * The read failed and a previous value was carried forward.
 *
 * `value` is deliberately still populated — hiding it would be worse than
 * showing a stale number, as long as the staleness is visible. The UI renders
 * it with a dotted underline and the `asOf` date.
 */
export function unreadable(carried: number | null, asOf?: string): MetricCell {
  return { value: carried, state: 'unreadable', asOf };
}

/** Withheld by the platform until it grants a permission. Never a 0. */
export function awaitingPermission(opts: { basis?: ReachBasis; asOf?: string } = {}): MetricCell {
  return { value: null, state: 'awaiting_permission', ...opts };
}

/** Never successfully read. */
export function neverFetched(): MetricCell {
  return { value: null, state: 'never_fetched' };
}

/**
 * Whether a cell may take part in a sum.
 *
 * Only `measured` counts. An `unreadable` cell carries a real-looking number
 * that is by definition out of date, and adding it silently reintroduces the
 * problem this module exists to remove.
 */
export function isSummable(cell: MetricCell): cell is MetricCell & { value: number } {
  return cell.state === 'measured' && cell.value !== null;
}

/**
 * Sum cells, reporting how many were left out.
 *
 * Returns `null` when nothing was summable, so a card shows `—` rather than a
 * confident 0 built from four unknowns.
 */
export function sumCells(cells: MetricCell[]): { total: number | null; counted: number; skipped: number } {
  const summable = cells.filter(isSummable);
  return {
    total: summable.length ? summable.reduce((acc, c) => acc + c.value, 0) : null,
    counted: summable.length,
    skipped: cells.length - summable.length,
  };
}

/**
 * Whether two reach-family cells may be compared or added.
 *
 * A view and an impression are different denominators; a 30-day window is not
 * a lifetime total at all. The table uses this to disable sorting on a reach
 * column while more than one platform is on screen, which enforces the rule
 * mechanically rather than trusting the reader to remember it.
 */
export function basesAreComparable(a: ReachBasis | undefined, b: ReachBasis | undefined): boolean {
  return a !== undefined && a === b;
}

/**
 * Whether an engagement rate over this denominator means anything.
 *
 * `reach_30d` gets no rate: the denominator shrinks as the pin ages while the
 * numerator only grows, so the rate climbs on its own with no change in
 * performance.
 */
export function supportsRate(basis: ReachBasis | undefined): boolean {
  return basis === 'impressions' || basis === 'views' || basis === 'reach';
}

/** The reach-family field, kept separate from the engagement fields. */
export const REACH_FIELD = 'impressions' satisfies CumulativeMetricField;

/** Fields that add up to "engagement". Excludes saves, clicks, bookmarks, reach. */
export const ENGAGEMENT_FIELDS = ['likes', 'comments', 'shares'] as const satisfies readonly CumulativeMetricField[];

/**
 * Counters of one kind of action, which mean the same thing on every platform
 * that reports them, so a cross-platform total of each is a real quantity.
 *
 * Unlike the reach family, a link click on LinkedIn and one on X are the same
 * act. Each still sums over `measured` cells only, and a total is null when no
 * platform in view measured the field.
 */
export const ACTION_FIELDS = [
  'saves',
  'linkClicks',
  'profileVisits',
  'follows',
] as const satisfies readonly CumulativeMetricField[];

/**
 * Average watch time per view, in seconds, or null.
 *
 * Only over a `views` denominator: total watch time divided by impressions is
 * not a watch time, because an impression is not a play. Both cells must be
 * measured; a carried-forward value on either side would mix two reads.
 */
export function averageWatchSeconds(watch: MetricCell | undefined, views: MetricCell | undefined): number | null {
  if (!watch || !views || !isSummable(watch) || !isSummable(views)) return null;
  if (views.basis !== 'views' || views.value === 0) return null;
  return Math.round((watch.value / views.value) * 10) / 10;
}
