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
import { applyMonotonicGuard, hasUnmeasuredField, isRefreshDue } from '@/lib/services/metrics-refresh-service';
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

/**
 * A zero written because a platform has no such endpoint is not a measurement.
 *
 * `REQUIRED_METRIC_FIELDS` used to force likes/comments/shares/impressions to 0
 * whenever a value was missing, with no idea whether the platform could report
 * them. That is what put `likes: 0` on every Pinterest pin — v5 has no likes
 * endpoint — and then rendered it beside LinkedIn's real counts.
 */
describe('capability-aware zeros', () => {
  it('leaves an unsupported field off the document instead of writing 0', () => {
    const { metrics } = applyMonotonicGuard(
      { likes: 0, comments: 0, shares: 0, impressions: 1200 },
      undefined,
      { platform: 'pinterest' },
    );

    // Pinterest exposes none of the three via API v5.
    expect(metrics.likes).toBeUndefined();
    expect(metrics.comments).toBeUndefined();
    expect(metrics.shares).toBeUndefined();
    // But it does report a reach-family number.
    expect(metrics.impressions).toBe(1200);
  });

  it('still writes 0 for a field the platform genuinely measures', () => {
    const { metrics } = applyMonotonicGuard(
      { likes: 0, comments: 0, shares: 0, impressions: 0 },
      undefined,
      { platform: 'linkedin' },
    );

    // A LinkedIn post really can have zero likes.
    expect(metrics.likes).toBe(0);
    expect(metrics.comments).toBe(0);
  });

  it('keeps the old unconditional behaviour when no platform is given', () => {
    const { metrics } = applyMonotonicGuard(
      { likes: 0, comments: 0, shares: 0, impressions: 0 },
      undefined,
    );
    expect(metrics.likes).toBe(0);
    expect(metrics.impressions).toBe(0);
  });
});

/**
 * Instagram's move off the deprecated `impressions` onto `views` changes what
 * the number counts. Every IG post has `impressions: 0` stored, and the guard
 * permits increases — so without this the first `views` read jumps 0 -> N and
 * `daily-rollup` books the post's whole lifetime as a single day. That is the
 * phantom spike these tests exist to prevent, arriving through the front door.
 */
describe('rebasing a metric that changed meaning', () => {
  it('takes the new value and flags it rather than diffing incomparable numbers', () => {
    const { metrics, rebasedFields, degradedFields } = applyMonotonicGuard(
      { likes: 4, comments: 0, shares: 0, impressions: 3100, basis: { impressions: 'views' } },
      { likes: 4, comments: 0, shares: 0, impressions: 0 },
      { platform: 'instagram', previousBasis: { impressions: 'impressions' } },
    );

    expect(metrics.impressions).toBe(3100);
    expect(rebasedFields).toContain('impressions');
    // Not "degraded" — the read succeeded. It is simply a different quantity.
    expect(degradedFields).not.toContain('impressions');
  });

  it('does not rebase when the basis is unchanged', () => {
    const { rebasedFields } = applyMonotonicGuard(
      { likes: 1, comments: 0, shares: 0, impressions: 900, basis: { impressions: 'views' } },
      { likes: 1, comments: 0, shares: 0, impressions: 400 },
      { platform: 'tiktok', previousBasis: { impressions: 'views' } },
    );
    expect(rebasedFields).toHaveLength(0);
  });

  it('does not rebase when there is no previous basis to compare against', () => {
    // First ever read. Nothing to be incomparable with.
    const { rebasedFields, metrics } = applyMonotonicGuard(
      { likes: 0, comments: 0, shares: 0, impressions: 50, basis: { impressions: 'views' } },
      undefined,
      { platform: 'instagram' },
    );
    expect(rebasedFields).toHaveLength(0);
    expect(metrics.impressions).toBe(50);
  });

  it('still floors a genuine decrease within the same basis', () => {
    const { metrics, degradedFields } = applyMonotonicGuard(
      { likes: 0, comments: 0, shares: 0, impressions: 12, basis: { impressions: 'impressions' } },
      { likes: 0, comments: 0, shares: 0, impressions: 2400 },
      { platform: 'linkedin', previousBasis: { impressions: 'impressions' } },
    );
    expect(metrics.impressions).toBe(2400);
    expect(degradedFields).toContain('impressions');
  });
});

/**
 * Instagram and Threads withhold views, reach, saves and shares from a token
 * without the insights permission, so those fields sit at a placeholder 0
 * marked degraded. The first real read once it is granted is the post's whole
 * lifetime and must not be booked as one day of engagement.
 */
describe('first measurement of a never-measured field', () => {
  const placeholder = stored({ impressions: 0, shares: 0 });

  it('rebases a field whose only previous value was the degraded placeholder', () => {
    const { metrics, rebasedFields, degradedFields } = applyMonotonicGuard(
      { likes: 3, comments: 0, shares: 2, impressions: 512, clicks: 10 },
      placeholder,
      { previousDegraded: ['impressions', 'shares'] },
    );
    expect(metrics.impressions).toBe(512);
    expect(metrics.shares).toBe(2);
    expect(rebasedFields).toEqual(expect.arrayContaining(['impressions', 'shares']));
    expect(degradedFields).toEqual([]);
  });

  it('does not rebase a field that was not degraded before', () => {
    const { rebasedFields } = applyMonotonicGuard(
      { likes: 3, comments: 0, shares: 0, impressions: 512, clicks: 10 },
      placeholder,
      { previousDegraded: ['shares'] },
    );
    expect(rebasedFields).toEqual([]);
  });

  it('does not rebase a degraded field that was carrying a real reading', () => {
    const { metrics, rebasedFields } = applyMonotonicGuard(
      { likes: 3, comments: 0, shares: 0, impressions: 3000, clicks: 10 },
      stored(),
      { previousDegraded: ['impressions'] },
    );
    expect(metrics.impressions).toBe(3000);
    expect(rebasedFields).toEqual([]);
  });

  it('keeps it degraded while the platform still withholds it', () => {
    const { metrics, rebasedFields, degradedFields } = applyMonotonicGuard(
      { likes: 4, comments: 0, shares: 0, impressions: 0, unavailable: ['impressions'] },
      placeholder,
      { previousDegraded: ['impressions'] },
    );
    expect(metrics.impressions).toBe(0);
    expect(degradedFields).toContain('impressions');
    expect(rebasedFields).toEqual([]);
  });
});

describe('hasUnmeasuredField', () => {
  const ig = (metrics: Partial<PostMetrics>, degradedFields: string[] | null) =>
    ({
      platform: 'instagram',
      platformMetrics: { instagram: { metrics: { ...stored(), ...metrics }, degradedFields } },
    }) as unknown as Parameters<typeof hasUnmeasuredField>[0];

  it('keeps an Instagram post whose views were never measured', () => {
    expect(hasUnmeasuredField(ig({ impressions: 0 }, ['impressions', 'reach']))).toBe(true);
  });

  it('drops it once every degraded field holds a real reading', () => {
    expect(hasUnmeasuredField(ig({ impressions: 900 }, ['impressions']))).toBe(false);
    expect(hasUnmeasuredField(ig({ impressions: 900 }, null))).toBe(false);
  });

  it('never keeps platforms whose old posts cannot be read', () => {
    for (const platform of ['linkedin', 'x', 'facebook']) {
      expect(
        hasUnmeasuredField({
          platform,
          platformMetrics: { [platform]: { metrics: stored({ impressions: 0 }), degradedFields: ['impressions'] } },
        } as unknown as Parameters<typeof hasUnmeasuredField>[0]),
      ).toBe(false);
    }
  });
});
