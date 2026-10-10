/**
 * Engagement earned per day, from consecutive cumulative readings.
 *
 * The rules here are the ones that separate a real time series from an invented
 * one, and each has a specific failure it prevents:
 *
 *   - a day with no reading is null, not 0   (a 0 claims we looked)
 *   - a multi-day delta is NOT divided       (dividing fabricates readings)
 *   - reach is not summed across bases       (views + impressions is not a quantity)
 *   - a degraded field contributes nothing   (its delta is 0 by construction)
 */
import { buildEngagementSeries } from '@/lib/metrics/engagement-series';

type Row = Record<string, unknown>;
let rows: Row[] = [];

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => {
    const q = {
      where: () => q,
      orderBy: () => q,
      get: async () => ({ docs: rows.map((r) => ({ data: () => r })) }),
    };
    return { collection: () => q };
  },
}));

const snap = (over: Row): Row => ({
  postId: 'p1',
  platform: 'linkedin',
  workspaceId: 'ws1',
  reachBasis: 'impressions',
  likes: 0,
  comments: 0,
  shares: 0,
  impressions: 0,
  ...over,
});

const window = { from: new Date('2026-08-10T00:00:00Z'), to: new Date('2026-08-13T00:00:00Z') };
const run = () => buildEngagementSeries('ws1', window);
const day = (series: Awaited<ReturnType<typeof run>>, d: string) =>
  series.find((x) => x.date === d)!;

describe('buildEngagementSeries', () => {
  it('reports the difference between readings, not the lifetime total', async () => {
    rows = [
      snap({ date: '2026-08-10', likes: 10, impressions: 100 }),
      snap({ date: '2026-08-11', likes: 14, impressions: 180 }),
    ];
    const series = await run();
    // 14 lifetime likes, 4 earned that day.
    expect(day(series, '2026-08-11').engagement).toBe(4);
    expect(day(series, '2026-08-11').impressions).toBe(80);
  });

  it('leaves an unobserved day null, never zero', async () => {
    rows = [
      snap({ date: '2026-08-10', likes: 10 }),
      snap({ date: '2026-08-11', likes: 12 }),
    ];
    const series = await run();
    // Nothing was read on the 12th or 13th. A 0 would claim otherwise.
    expect(day(series, '2026-08-12').engagement).toBeNull();
    expect(day(series, '2026-08-13').engagement).toBeNull();
    expect(day(series, '2026-08-12').posts).toBe(0);
  });

  it('does not amortise a multi-day gap, and marks its span', async () => {
    rows = [
      snap({ date: '2026-08-10', likes: 10 }),
      snap({ date: '2026-08-13', likes: 19 }),
    ];
    const series = await run();
    // All 9 land on the day they were observed, flagged as covering 3 days.
    expect(day(series, '2026-08-13').engagement).toBe(9);
    expect(day(series, '2026-08-13').spanDays).toBe(3);
    // Dividing by three would invent two readings nobody took.
    expect(day(series, '2026-08-11').engagement).toBeNull();
    expect(day(series, '2026-08-12').engagement).toBeNull();
  });

  it('refuses a reach total when the day mixes bases', async () => {
    rows = [
      snap({ date: '2026-08-10', impressions: 100 }),
      snap({ date: '2026-08-11', impressions: 150 }),
      snap({ postId: 'p2', platform: 'tiktok', reachBasis: 'views', date: '2026-08-10', impressions: 10 }),
      snap({ postId: 'p2', platform: 'tiktok', reachBasis: 'views', date: '2026-08-11', impressions: 90 }),
    ];
    const series = await run();
    const d = day(series, '2026-08-11');
    // 50 impressions + 80 views is not 130 of anything.
    expect(d.impressions).toBeNull();
    expect(d.reachBasis).toBeNull();
    // Engagement is comparable everywhere, so it still sums — to zero here,
    // because only reach moved.
    expect(d.engagement).toBe(0);
    // ...and `posts` counts posts that EARNED engagement, not posts that had a
    // reading. Both posts were sampled and neither earned anything, so this is
    // 0 rather than 2. It used to be 2, which is how prd came to read
    // "9 engagement across 8 posts" on a day when six of the eight were flat.
    expect(d.posts).toBe(0);
  });

  it('excludes a carried-forward field from the total and marks the day', async () => {
    rows = [
      snap({ date: '2026-08-10', likes: 10, impressions: 100 }),
      snap({ date: '2026-08-11', likes: 10, impressions: 100, degradedFields: ['likes', 'impressions'] }),
    ];
    const series = await run();
    const d = day(series, '2026-08-11');
    // likes was carried forward, so its 0 delta is an artefact and is dropped.
    // comments and shares WERE read and were genuinely 0, so the total is 0 —
    // of what was measured. `sumCells` behaves the same way.
    expect(d.engagement).toBe(0);
    // Reach had only one component, and it was unreadable.
    expect(d.impressions).toBeNull();
    // The part that stops the 0 from lying: the bar is marked incomplete.
    expect(d.degraded).toBe(true);
  });

  it('does not mark a clean day as degraded', async () => {
    rows = [
      snap({ date: '2026-08-10', likes: 10 }),
      snap({ date: '2026-08-11', likes: 12 }),
    ];
    expect(day(await run(), '2026-08-11').degraded).toBe(false);
  });

  it('never reports a negative delta', async () => {
    rows = [
      snap({ date: '2026-08-10', likes: 50 }),
      snap({ date: '2026-08-11', likes: 12 }),
    ];
    const series = await run();
    // Cumulative counters do not go down; a decrease is a failed read.
    expect(day(series, '2026-08-11').engagement).toBe(0);
  });

  it('excludes rows for a platform the post no longer publishes to', async () => {
    rows = [
      snap({ date: '2026-08-10', likes: 10, isBoundPlatform: false }),
      snap({ date: '2026-08-11', likes: 99, isBoundPlatform: false }),
    ];
    const series = await run();
    // Frozen history: nothing refreshes it, so every later delta is structural.
    expect(day(series, '2026-08-11').engagement).toBeNull();
  });

  it('emits one entry per day in the window', async () => {
    rows = [];
    const series = await run();
    expect(series.map((d) => d.date)).toEqual([
      '2026-08-10', '2026-08-11', '2026-08-12', '2026-08-13',
    ]);
  });
});

describe('buildEngagementSeries estimatedReach', () => {
  it('leaves out accounts whose daily figure comes from the platform', async () => {
    rows = [
      snap({ postId: 'li', accountId: 'profile', date: '2026-08-10', impressions: 100 }),
      snap({ postId: 'li', accountId: 'profile', date: '2026-08-11', impressions: 180 }),
      snap({ postId: 'ig', accountId: 'insta', platform: 'instagram', reachBasis: 'views', date: '2026-08-10', impressions: 50 }),
      snap({ postId: 'ig', accountId: 'insta', platform: 'instagram', reachBasis: 'views', date: '2026-08-11', impressions: 70 }),
    ];
    const series = await buildEngagementSeries('ws1', window, {}, { exactReachFrom: new Map([['profile', '2026-08-01']]) });
    // Only Instagram's 20 is estimated; LinkedIn's 80 is LinkedIn's to report.
    expect(day(series, '2026-08-11').estimatedReach).toBe(20);
    expect(day(series, '2026-08-11').estimatedSpanDays).toBe(1);
    // The engagement chart's one-basis rule is untouched.
    expect(day(series, '2026-08-11').impressions).toBeNull();
  });

  it('is null on a day nothing outside the exact accounts was read', async () => {
    rows = [
      snap({ accountId: 'profile', date: '2026-08-10', impressions: 100 }),
      snap({ accountId: 'profile', date: '2026-08-11', impressions: 180 }),
    ];
    const series = await buildEngagementSeries('ws1', window, {}, { exactReachFrom: new Map([['profile', '2026-08-01']]) });
    expect(day(series, '2026-08-11').estimatedReach).toBeNull();
  });

  it('still estimates the days before a platform can reach back to', async () => {
    rows = [
      snap({ accountId: 'pins', date: '2026-08-10', impressions: 100 }),
      snap({ accountId: 'pins', date: '2026-08-11', impressions: 130 }),
      snap({ accountId: 'pins', date: '2026-08-12', impressions: 150 }),
    ];
    const series = await buildEngagementSeries('ws1', window, {}, { exactReachFrom: new Map([['pins', '2026-08-12']]) });
    expect(day(series, '2026-08-11').estimatedReach).toBe(30);
    expect(day(series, '2026-08-12').estimatedReach).toBeNull();
  });
});

describe('buildEngagementSeries partial and exact engagement', () => {
  it('does not mark a day partial for counters the platform does not have', async () => {
    // Pinterest snapshots carry no likes, comments or shares at all.
    const pin = (over: Row): Row => ({ postId: 'pin', platform: 'pinterest', workspaceId: 'ws1', impressions: 0, saves: 0, ...over });
    rows = [pin({ date: '2026-08-10', impressions: 10 }), pin({ date: '2026-08-11', impressions: 30 })];
    const d = day(await run(), '2026-08-11');
    expect(d.degraded).toBe(false);
    expect(d.engagement).toBeNull();
  });

  it('still marks a day partial when a counter failed to read', async () => {
    rows = [
      snap({ date: '2026-08-10', likes: 10, comments: 2 }),
      snap({ date: '2026-08-11', likes: 12, comments: 2, degradedFields: ['comments'] }),
    ];
    const d = day(await run(), '2026-08-11');
    expect(d.degraded).toBe(true);
    expect(d.estimatedDegraded).toBe(true);
    expect(d.engagement).toBe(2);
  });

  it('leaves accounts with a platform engagement figure out of the estimate', async () => {
    rows = [
      snap({ postId: 'li', accountId: 'profile', date: '2026-08-10', likes: 1 }),
      snap({ postId: 'li', accountId: 'profile', date: '2026-08-11', likes: 5, degradedFields: ['comments'] }),
      snap({ postId: 'ig', accountId: 'insta', platform: 'instagram', date: '2026-08-10', likes: 2 }),
      snap({ postId: 'ig', accountId: 'insta', platform: 'instagram', date: '2026-08-11', likes: 5 }),
    ];
    const series = await buildEngagementSeries('ws1', window, {}, { exactEngagementFrom: new Map([['profile', '2026-08-01']]) });
    const d = day(series, '2026-08-11');
    expect(d.engagement).toBe(7);
    expect(d.estimatedEngagement).toBe(3);
    expect(d.estimatedPosts).toBe(1);
    // LinkedIn's failed comment read is LinkedIn's problem to report, not the estimate's.
    expect(d.estimatedDegraded).toBe(false);
  });
});
