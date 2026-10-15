/**
 * Instagram and Threads withhold views, reach, saves and shares from a token
 * without the insights permission. The refresh stores a placeholder 0
 * marked degraded, and that 0 used to reach the screen as "0 views". These pin
 * that a never-measured field is shown as unavailable, never summed, and that
 * its post is captioned as still refreshing past the 30-day window.
 */
import { buildMetricCells } from '@/lib/metrics/build-cells';
import { isSummable, sumCells } from '@/lib/metrics/metric-model';
import { refreshCadence } from '@/lib/metrics/refresh-cadence';
import { hasUnmeasuredField, isNeverMeasured } from '@/lib/metrics/unmeasured';
import type { PlatformMetrics } from '@/types/database';

const row = (over: Partial<PlatformMetrics> = {}): PlatformMetrics =>
  ({
    metrics: { likes: 3, comments: 1, shares: 0, impressions: 0, saves: 0, reach: 0 },
    fetchedAt: '2026-10-11T12:00:00.000Z',
    platformPostId: 'm1',
    degradedFields: ['impressions', 'shares', 'saves', 'reach'],
    ...over,
  }) as unknown as PlatformMetrics;

describe('never-measured Instagram fields', () => {
  it('becomes awaiting_permission with no value, not a stale 0', () => {
    const cells = buildMetricCells('instagram', row());
    for (const f of ['impressions', 'shares'] as const) {
      expect(cells[f].state).toBe('awaiting_permission');
      expect(cells[f].value).toBeNull();
      expect(isSummable(cells[f])).toBe(false);
    }
    expect(cells.likes.state).toBe('measured');
  });

  it('is left out of totals instead of counted as 0', () => {
    const cells = buildMetricCells('instagram', row());
    expect(sumCells([cells.impressions, cells.impressions]).total).toBeNull();
    expect(sumCells([cells.likes, cells.shares]).total).toBe(3);
  });

  it('keeps a degraded field that carries a real earlier reading as unreadable', () => {
    const cells = buildMetricCells(
      'instagram',
      row({ metrics: { likes: 3, comments: 1, shares: 0, impressions: 820 } as PlatformMetrics['metrics'] }),
    );
    expect(cells.impressions.state).toBe('unreadable');
    expect(cells.impressions.value).toBe(820);
  });

  it('applies only to platforms whose gap is a pending permission', () => {
    const cells = buildMetricCells('linkedin', row());
    expect(cells.impressions.state).toBe('unreadable');
    expect(isNeverMeasured('x', 'impressions', row())).toBe(false);
    expect(isNeverMeasured('threads', 'impressions', row())).toBe(true);
  });

  it('flags the post, and stops once every field is measured', () => {
    expect(hasUnmeasuredField({ platform: 'instagram', platformMetrics: { instagram: row() } })).toBe(true);
    expect(
      hasUnmeasuredField({ platform: 'instagram', platformMetrics: { instagram: row({ degradedFields: [] }) } }),
    ).toBe(false);
  });
});

describe('refreshCadence for a never-measured post', () => {
  const now = new Date('2026-12-01T00:00:00Z');
  const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000);

  it('says it is still refreshing past 30 days', () => {
    expect(refreshCadence(daysAgo(45), now)).toBe('ended');
    expect(refreshCadence(daysAgo(45), now, { unmeasured: true })).toBe('everyThreeDays');
  });

  it('ends at the never-measured horizon', () => {
    expect(refreshCadence(daysAgo(91), now, { unmeasured: true })).toBe('ended');
  });

  it('does not change a post inside the window', () => {
    expect(refreshCadence(daysAgo(1), now, { unmeasured: true })).toBe(refreshCadence(daysAgo(1), now));
  });
});

it('keeps the reach basis on an awaiting cell, so it is labelled Views', () => {
  const cells = buildMetricCells('instagram', row({ basis: { impressions: 'views' } } as Partial<PlatformMetrics>));
  expect(cells.impressions.basis).toBe('views');
});
