/**
 * Turning daily series into the bars the analytics page draws.
 *
 * Pure and free of `next-intl`, so jest can reach it. Every function keeps the
 * series' one rule: null means nothing was observed, and a bucket of nothing
 * but nulls is null, never 0. A bar of height zero claims a measurement.
 */

export type Series = readonly (number | null)[]

/** The sum of what was observed, or null when nothing was. */
export function sumSeries(values: Series): number | null {
  let total: number | null = null
  for (const v of values) if (v !== null) total = (total ?? 0) + v
  return total
}

/** Day-by-day sum of several series of equal length; null where all are null. */
export function addSeries(list: readonly Series[], length: number): (number | null)[] {
  return Array.from({ length }, (_, i) => sumSeries(list.map((s) => s[i] ?? null)))
}

/**
 * A relative change as a 0-1 fraction (0.31 is "+31%"), or null when the
 * baseline cannot support one: nothing measured before, or a zero baseline,
 * where any rise is an infinite percentage.
 */
export function percentChange(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null || previous <= 0) return null
  return (current - previous) / previous
}

/**
 * `count` bars over the window, for a tile's sparkline. Contiguous, as even as
 * the day count allows, oldest first. A window shorter than `count` gets one
 * bar per day rather than empty bars.
 */
export function sparkBuckets(values: Series, count = 14): (number | null)[] {
  const n = Math.min(count, values.length)
  if (n === 0) return []
  const out: (number | null)[] = []
  for (let i = 0; i < n; i++) {
    const from = Math.floor((i * values.length) / n)
    const to = Math.floor(((i + 1) * values.length) / n)
    out.push(sumSeries(values.slice(from, to)))
  }
  return out
}

/** The first and last day each `sparkBuckets` bar covers, split the same way. */
export function sparkRanges(days: readonly string[], count = 14): Array<{ start: string; end: string }> {
  const n = Math.min(count, days.length)
  const out: Array<{ start: string; end: string }> = []
  for (let i = 0; i < n; i++) {
    const from = Math.floor((i * days.length) / n)
    const to = Math.floor(((i + 1) * days.length) / n)
    out.push({ start: days[from], end: days[to - 1] })
  }
  return out
}

export type Granularity = 'day' | 'week' | 'month'

export interface Bucket {
  /** First and last day the bucket covers, YYYY-MM-DD. */
  start: string
  end: string
  value: number | null
  /** The same span of the previous window: same position, same length. */
  previous: number | null
  /** Shorter than a full bucket: only the oldest one can be. */
  partial: boolean
}

const SIZE: Record<Granularity, number> = { day: 1, week: 7, month: 30 }

/**
 * Group a window's days into buckets, each beside the matching span of the
 * previous window.
 *
 * Counted back from the LAST day, so the newest bar is always whole and ends
 * on the day the reader is looking at; the oldest absorbs the remainder and
 * says so. "Month" is 30 days, not a calendar month: two calendar months
 * differ in length, and a bar that is longer for no reason reads as growth.
 */
export function bucketPair(
  days: readonly string[],
  current: Series,
  previous: Series,
  granularity: Granularity,
): Bucket[] {
  const size = SIZE[granularity]
  const out: Bucket[] = []
  for (let end = days.length; end > 0; end -= size) {
    const start = Math.max(0, end - size)
    out.unshift({
      start: days[start],
      end: days[end - 1],
      value: sumSeries(current.slice(start, end)),
      previous: sumSeries(previous.slice(start, end)),
      partial: end - start < size,
    })
  }
  return out
}

/** Bars that stay readable: daily up to a fortnight, weekly beyond. */
export function granularityFor(dayCount: number): Granularity {
  return dayCount <= 14 ? 'day' : 'week'
}

/** How many posts went out in each bucket, from their publish days. */
export function postsPerBucket(buckets: readonly Bucket[], publishedDays: readonly string[]): number[] {
  return buckets.map((b) => publishedDays.filter((d) => d >= b.start && d <= b.end).length)
}
