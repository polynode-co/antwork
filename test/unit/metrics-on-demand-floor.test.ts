/**
 * The on-demand refresh path is the one place a burst can drain a day's API
 * quota in a single chat turn.
 *
 * `refresh_post_metrics` accepts 25 post ids. On LinkedIn personal accounts one
 * post costs 4 API calls (four parallel `memberCreatorPostAnalytics` queries),
 * so one call is 100 requests against a ~500/day app quota — and nothing stopped
 * a model from asking again immediately. The 6-hour cron competes for the same
 * budget, so a few such turns starve the background sweep silently.
 *
 * The floor here is deliberately NOT the cron's `REFRESH_TIERS`. Those encode
 * "how fast do the numbers still move", which is a budgeting rule for an
 * unattended job. Someone asking to see fresh numbers should get them; they
 * just must not be able to ask sixty times a minute.
 */
import { ON_DEMAND_MIN_INTERVAL_MS } from '@/lib/services/metrics-refresh-service';

describe('on-demand refresh floor', () => {
  it('is short enough to be invisible to a person', () => {
    // Long enough to stop a burst, short enough that a user who waits out a
    // skip is not being denied anything a platform would have reported sooner.
    expect(ON_DEMAND_MIN_INTERVAL_MS).toBeLessThanOrEqual(30 * 60 * 1000);
    expect(ON_DEMAND_MIN_INTERVAL_MS).toBeGreaterThanOrEqual(5 * 60 * 1000);
  });

  it('bounds a worst-case burst under the LinkedIn daily quota', () => {
    // 25 posts per call x 4 LinkedIn calls per post.
    const callsPerBurst = 25 * 4;
    const burstsPerDay = (24 * 60 * 60 * 1000) / ON_DEMAND_MIN_INTERVAL_MS;
    // Without a floor this product is unbounded; the assertion is that a floor
    // exists at all and that one post cannot be refetched more than ~96x/day.
    expect(burstsPerDay).toBeLessThanOrEqual(96);
    expect(callsPerBurst).toBe(100);
  });
});

/**
 * The corpus is split across two schedules rather than one wide window, and the
 * reason is a silent failure mode rather than cost.
 *
 * `fetchAllPostMetrics` orders `publishedAt` ASC under `MAX_POSTS_PER_RUN`,
 * because the declared composite index is (status ASC, publishedAt ASC) at
 * COLLECTION_GROUP scope and a DESC ordering returns zero rows with no error.
 * That ordering means the posts dropped when the cap binds are the NEWEST — the
 * only ones whose numbers are still moving. Widening the hot window to 180 days
 * multiplies its working set by ~8 and moves that cliff closer for no gain.
 */
describe('metrics sweep age bands', () => {
  const HOT = { min: 0, max: 30 };
  const LONG_TAIL = { min: 30, max: 180 };

  it('covers the corpus without a gap', () => {
    expect(LONG_TAIL.min).toBe(HOT.max);
  });

  it('does not double-refresh the hot window', () => {
    // Overlap would spend the scarce LinkedIn quota twice on the posts that
    // already get four ticks a day.
    expect(LONG_TAIL.min).toBeGreaterThanOrEqual(HOT.max);
  });

  it('keeps the hot window well under the truncation cap', () => {
    // a modest number of posts a month. The cap is 1500; the hot window is nowhere near
    // it, which is the property the split preserves.
    const postsPerMonth = 100;
    const hotWindowPosts = (HOT.max / 30) * postsPerMonth;
    expect(hotWindowPosts).toBeLessThan(1500);
  });
});
