/**
 * The engagement pipeline treats every stored metric as a cumulative lifetime
 * counter, and `daily-rollup` derives each day's engagement by diffing
 * consecutive snapshots. That only works if the counters never move backwards.
 *
 * They did. A rate-limited LinkedIn sub-query returned 0 instead of an error, so
 * a post sitting at 2,400 impressions recorded 0, and the next day's diff
 * re-counted its entire lifetime as one day of engagement, so impressions
 * swung wildly on consecutive days.
 *
 * These tests pin the invariant that prevents it.
 */
import { applyMonotonicGuard, isRefreshDue } from '@/lib/services/metrics-refresh-service';
import type { PostMetrics } from '@/types/database';

const stored = (over: Partial<PostMetrics> = {}): PostMetrics => ({
  likes: 3,
  comments: 0,
  shares: 0,
  impressions: 2400,
  clicks: 10,
  ...over,
});

describe('applyMonotonicGuard', () => {
  it('accepts a normal read where every counter grew', () => {
    const { metrics, degradedFields } = applyMonotonicGuard(
      { likes: 4, comments: 1, shares: 0, impressions: 3468, clicks: 14 },
      stored(),
    );
    expect(metrics.impressions).toBe(3468);
    expect(metrics.likes).toBe(4);
    expect(degradedFields).toEqual([]);
  });

  it('carries forward a field the fetcher could not read, instead of writing 0', () => {
    const { metrics, degradedFields } = applyMonotonicGuard(
      { likes: 3, comments: 0, shares: 0, impressions: 0, unavailable: ['impressions'] },
      stored(),
    );
    expect(metrics.impressions).toBe(2400);
    expect(degradedFields).toEqual(['impressions']);
  });

  it('carries forward a counter that regressed even without an unavailable flag', () => {
    // The exact production shape: likes held at 3, impressions collapsed to 0.
    const { metrics, degradedFields } = applyMonotonicGuard(
      { likes: 3, comments: 0, shares: 0, impressions: 0 },
      stored(),
    );
    expect(metrics.impressions).toBe(2400);
    expect(degradedFields).toContain('impressions');
  });

  it('produces a zero day-over-day delta for a degraded read', () => {
    const previous = stored();
    const { metrics } = applyMonotonicGuard(
      { likes: 3, comments: 0, shares: 0, impressions: 0, unavailable: ['impressions'] },
      previous,
    );
    // This is what daily-rollup would compute for the day.
    expect(metrics.impressions - previous.impressions).toBe(0);
  });

  it('does not invent history for a post with no previous snapshot', () => {
    const { metrics, degradedFields } = applyMonotonicGuard(
      { likes: 0, comments: 0, shares: 0, impressions: 0, unavailable: ['impressions'] },
      undefined,
    );
    expect(metrics.impressions).toBe(0);
    expect(degradedFields).toEqual(['impressions']);
  });

  it('keeps an optional field the platform stopped reporting', () => {
    const { metrics } = applyMonotonicGuard(
      { likes: 5, comments: 0, shares: 0, impressions: 3000 },
      stored(),
    );
    expect(metrics.clicks).toBe(10);
  });

  it('records a new optional field the first time it appears', () => {
    const { metrics } = applyMonotonicGuard(
      { likes: 5, comments: 0, shares: 0, impressions: 3000, saves: 2 },
      stored(),
    );
    expect(metrics.saves).toBe(2);
  });

  it('never emits a value below the stored one, across every field', () => {
    const previous = stored({ likes: 10, comments: 4, shares: 2, impressions: 900, clicks: 7 });
    const { metrics } = applyMonotonicGuard(
      { likes: 0, comments: 0, shares: 0, impressions: 0, clicks: 0 },
      previous,
    );
    for (const field of ['likes', 'comments', 'shares', 'impressions', 'clicks'] as const) {
      expect(metrics[field]).toBeGreaterThanOrEqual(previous[field]!);
    }
  });
});

describe('isRefreshDue', () => {
  const now = new Date('2026-08-25T12:00:00Z');
  const ago = (hours: number) => new Date(now.getTime() - hours * 3600_000);

  it('refreshes a post that has never been read', () => {
    expect(isRefreshDue(ago(5), undefined, now)).toBe(true);
  });

  it('refreshes a fresh post on every tick', () => {
    // < 48h old: engagement moves fastest in the first days.
    expect(isRefreshDue(ago(6), ago(6), now)).toBe(true);
  });

  it('holds a 3-day-old post to roughly daily', () => {
    expect(isRefreshDue(ago(72), ago(6), now)).toBe(false);
    expect(isRefreshDue(ago(72), ago(21), now)).toBe(true);
  });

  it('holds a 3-week-old post to roughly every third day', () => {
    expect(isRefreshDue(ago(24 * 21), ago(24), now)).toBe(false);
    expect(isRefreshDue(ago(24 * 21), ago(70), now)).toBe(true);
  });

  it('cuts total fetches per post lifetime by well over half', () => {
    // Simulate the 6h cron across a 30-day window and count actual fetches.
    const publishedAt = new Date('2026-07-26T00:00:00Z');
    let lastRefresh: Date | undefined;
    let fetches = 0;
    for (let tick = 0; tick < 30 * 4; tick++) {
      const at = new Date(publishedAt.getTime() + tick * 6 * 3600_000);
      if (isRefreshDue(publishedAt, lastRefresh, at)) {
        fetches++;
        lastRefresh = at;
      }
    }
    expect(fetches).toBeLessThan(40); // was a flat 120
    expect(fetches).toBeGreaterThan(15); // still dense over the window that matters
  });
});
