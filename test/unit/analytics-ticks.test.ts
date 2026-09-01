/**
 * Axis ticks have to survive a window of any length.
 *
 * Both failures this pins were visible in production:
 *   - a fixed 7px gap per day costs (n-1)*7, so a year is 2,548px of gap before
 *     a bar is drawn. Flex cannot shrink below it and the page grew a
 *     horizontal scrollbar.
 *   - day-of-month across a year reads "1 2 2 3 3 3 6 6" — the same numbers
 *     repeating — and an evenly spaced month name reads "Sept Sept Sept Oct".
 */
import { buildTicks, gapFor } from '@/lib/metrics/chart-axis';

const range = (n: number, from = '2026-01-01') => {
  const start = new Date(`${from}T00:00:00Z`);
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(start);
    d.setUTCDate(d.getUTCDate() + i);
    return d.toISOString().slice(0, 10);
  });
};

describe('gapFor', () => {
  it('keeps a comfortable gap on a short window', () => {
    expect(gapFor(14)).toBe(7);
    expect(gapFor(30)).toBe(7);
  });

  it('collapses the gap as the window grows', () => {
    expect(gapFor(90)).toBeLessThan(7);
    expect(gapFor(365)).toBe(0);
  });

  it('never lets total gap width exceed a realistic panel', () => {
    // ~830px inner width in the two-per-row layout. The old fixed 7px failed
    // this at every size past ~120 days.
    for (const n of [7, 30, 60, 90, 180, 365, 730]) {
      expect((n - 1) * gapFor(n)).toBeLessThan(830);
    }
  });
});

describe('buildTicks', () => {
  it('labels days on a short window', () => {
    const ticks = buildTicks(range(14));
    expect(ticks.length).toBeGreaterThan(0);
    expect(ticks.every((t) => /^\d{1,2}$/.test(t.label))).toBe(true);
  });

  it('labels month boundaries on a long window, one per month', () => {
    const ticks = buildTicks(range(365));
    // A year touches 13 month-starts when it does not begin on the 1st; from
    // Jan 1 it is exactly 12.
    expect(ticks.length).toBe(12);
    expect(new Set(ticks.map((t) => t.label)).size).toBe(12);
  });

  it('does not repeat a month name', () => {
    // The bug: evenly spaced ticks over 90 days printed Sept four times.
    const labels = buildTicks(range(90, '2026-09-01')).map((t) => t.label);
    expect(labels.length).toBe(new Set(labels).size);
  });

  it('puts the first month tick on the first day of that month', () => {
    const dates = range(120, '2026-03-15');
    const ticks = buildTicks(dates);
    for (const t of ticks.slice(1)) {
      expect(dates[t.index].slice(8, 10)).toBe('01');
    }
  });

  it('caps label count so they cannot overlap', () => {
    for (const n of [7, 30, 90, 365, 730]) {
      expect(buildTicks(range(n)).length).toBeLessThanOrEqual(25);
    }
  });

  it('handles an empty series', () => {
    expect(buildTicks([])).toEqual([]);
  });
});
