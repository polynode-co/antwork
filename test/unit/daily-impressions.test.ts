/**
 * "Impressions by day" plots what was EARNED each day, not lifetime totals on
 * the publish day. The prd case that prompted it: LinkedIn's own chart read
 * a figure for every day of 2026-10-04..09 while ours showed bars only on
 * the three publish days.
 */
import { buildDailyEngagement, buildDailyImpressions, utcDays } from '@/lib/metrics/daily-impressions';
import type { EngagementDay } from '@/lib/metrics/engagement-series';

const eday = (date: string, over: Partial<EngagementDay> = {}): EngagementDay => ({
  date,
  engagement: null,
  impressions: null,
  reachBasis: null,
  spanDays: 0,
  posts: 0,
  degraded: false,
  estimatedReach: null,
  estimatedSpanDays: 0,
  estimatedEngagement: null,
  estimatedEngagementSpanDays: 0,
  estimatedPosts: 0,
  estimatedDegraded: false,
  ...over,
});

describe('buildDailyImpressions', () => {
  const days = utcDays(new Date('2026-10-04T00:00:00Z'), new Date('2026-10-06T23:59:59Z'));

  it('plots LinkedIn’s own daily figure on every day, publish day or not', () => {
    const linkedin = new Map([
      ['2026-10-04', 556],
      ['2026-10-05', 378],
      ['2026-10-06', 114],
    ]);
    const out = buildDailyImpressions({
      days,
      engagementSeries: [],
      platformDaily: [{ platform: 'linkedin', series: linkedin }],
      publishedAt: ['2026-10-04T09:00:00Z'],
    });
    expect(out.map((d) => d.impressions)).toEqual([556, 378, 114]);
    expect(out.map((d) => d.source)).toEqual(['platform', 'platform', 'platform']);
    expect(out[0].platforms).toEqual(['linkedin']);
    expect(out.map((d) => d.published)).toEqual([1, 0, 0]);
  });

  it('adds the estimate for other accounts and says the day is mixed', () => {
    const out = buildDailyImpressions({
      days,
      engagementSeries: [eday('2026-10-05', { estimatedReach: 40, estimatedSpanDays: 3 })],
      platformDaily: [{ platform: 'facebook', series: new Map([['2026-10-05', 100]]) }],
      publishedAt: [],
    });
    expect(out[1]).toMatchObject({ impressions: 140, source: 'mixed', spanDays: 3, platforms: ['facebook'] });
  });

  it('leaves an unmeasured day null, never zero', () => {
    const out = buildDailyImpressions({ days, engagementSeries: [], platformDaily: [], publishedAt: [] });
    expect(out.every((d) => d.impressions === null && d.source === null)).toBe(true);
  });

  it('keeps a platform zero as a real zero', () => {
    const out = buildDailyImpressions({
      days,
      engagementSeries: [],
      platformDaily: [{ platform: 'pinterest', series: new Map([['2026-10-04', 0]]) }],
      publishedAt: [],
    });
    expect(out[0]).toMatchObject({ impressions: 0, source: 'platform' });
  });

  it('counts publishes by UTC day, as the bars are', () => {
    const out = buildDailyImpressions({
      days,
      engagementSeries: [],
      platformDaily: [],
      publishedAt: ['2026-10-04T23:30:00Z', '2026-10-05T00:30:00Z', null],
    });
    expect(out.map((d) => d.published)).toEqual([1, 1, 0]);
  });
});

describe('utcDays', () => {
  it('is inclusive and bounded', () => {
    expect(utcDays(new Date('2026-10-04T12:00:00Z'), new Date('2026-10-04T13:00:00Z'))).toEqual(['2026-10-04']);
    expect(utcDays(new Date('2000-01-01'), new Date('2030-01-01')).length).toBeLessThanOrEqual(800);
  });
});

describe('buildDailyEngagement', () => {
  const days = utcDays(new Date('2026-10-03T00:00:00Z'), new Date('2026-10-05T23:59:59Z'));

  it('plots the platform figure on days the snapshots never read', () => {
    // A LinkedIn profile: reactions + comments by day.
    const out = buildDailyEngagement({
      days,
      engagementSeries: [],
      platformDaily: [{ platform: 'linkedin', engagement: new Map([['2026-10-03', 4], ['2026-10-04', 4], ['2026-10-05', 2]]) }],
    });
    expect(out.map((d) => d.engagement)).toEqual([4, 4, 2]);
    expect(out.every((d) => d.source === 'platform' && d.spanDays === 0)).toBe(true);
  });

  it('adds the estimate for accounts the platform does not cover, and keeps its caveats', () => {
    const out = buildDailyEngagement({
      days,
      engagementSeries: [
        eday('2026-10-04', { estimatedEngagement: 3, estimatedEngagementSpanDays: 2, estimatedPosts: 1, estimatedDegraded: true }),
      ],
      platformDaily: [{ platform: 'linkedin', engagement: new Map([['2026-10-04', 4]]) }, { platform: 'instagram' }],
    });
    expect(out[1]).toMatchObject({ engagement: 7, source: 'mixed', platforms: ['linkedin'], posts: 1, spanDays: 2, degraded: true });
    expect(out[0]).toMatchObject({ engagement: null, source: null });
  });
});
