/**
 * Geometry for the analytics bar charts, independent of how many days are in
 * the window.
 *
 * Pure functions in a plain module rather than beside the components: the
 * charts import `next-intl`, which is ESM, so anything reachable from them is
 * unreachable from the jest node environment. These two are exactly the parts
 * worth testing.
 */

/**
 * Which days get an axis label, and what it says.
 *
 * Two regimes, because one number does not serve both:
 *
 *  - a short window labels every n-th day with its day-of-month, which is what
 *    you scan a fortnight by
 *  - a long window labels the FIRST DAY OF EACH MONTH with the month's name.
 *    Not every n-th day: day-of-month across a year reads "1 2 2 3 3 3 6 6",
 *    the same handful of numbers repeating, and an evenly spaced month name
 *    reads "Sept Sept Sept Sept Oct Oct" — a label per interval rather than per
 *    month. A month axis has to mark month boundaries or it is decoration.
 */
export function buildTicks(dates: string[]): Array<{ index: number; label: string }> {
  if (dates.length === 0) return []

  if (dates.length <= 70) {
    const every = Math.max(1, Math.ceil(dates.length / 12))
    return dates
      .map((date, index) => ({ index, label: String(new Date(`${date}T00:00:00`).getDate()) }))
      .filter((_, index) => index % every === 0)
  }

  const ticks: Array<{ index: number; label: string }> = []
  let lastMonth = -1
  dates.forEach((date, index) => {
    const d = new Date(`${date}T00:00:00`)
    const month = d.getMonth()
    if (month === lastMonth) return
    lastMonth = month
    ticks.push({ index, label: d.toLocaleDateString(undefined, { month: 'short' }) })
  })
  return ticks
}

/**
 * Horizontal gap between bars, in px, for a series of `n` days.
 *
 * A fixed gap is what broke this chart on a long window: at 7px it costs
 * `(n - 1) * 7`, so a year is 2,548px of gap alone before a single bar is
 * drawn. Flex cannot shrink below that, so the row pushed the whole page wide
 * and the analytics view grew a horizontal scrollbar.
 */
export function gapFor(n: number): number {
  if (n > 150) return 0
  if (n > 70) return 2
  if (n > 40) return 4
  return 7
}
