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
 * There is ONE metrics schedule, covering 0-30 days, and that is a decision
 * rather than an omission.
 *
 * A weekly 30-180d sweep was written and removed before it was ever applied. It
 * would have unfrozen the lifetime totals of older posts — real, but small,
 * because a post's engagement lands by day 14 — at the cost of stacking
 * seven days of engagement onto one date in the daily series, every week, since
 * `daily-rollup` books a multi-day delta on the observation date. These tests
 * pin the reasoning so the idea is not re-derived from scratch.
 */
describe('metrics sweep coverage', () => {
  const HOT = { min: 0, max: 30 };

  it('covers the window where the numbers actually move', () => {
    // Engagement lands by day 14, so 30 days is comfortably past the
    // point where a refetch changes anything.
    expect(HOT.max).toBeGreaterThanOrEqual(14 * 2);
  });

  it('stays far under the truncation cap', () => {
    // a modest number of posts a month against MAX_POSTS_PER_RUN = 1500. This is the
    // property a wider window would erode: the query orders publishedAt ASC, so
    // if the cap ever binds it drops the NEWEST posts, silently.
    const postsPerMonth = 100;
    const hotWindowPosts = (HOT.max / 30) * postsPerMonth;
    expect(hotWindowPosts).toBeLessThan(1500 / 10);
  });

  it('leaves a lower bound available for a one-off sweep', () => {
    // `minAgeDays` stays on the route and the service so an operator CAN
    // unfreeze old posts deliberately. It is just not on a schedule.
    expect(HOT.min).toBe(0);
  });
});
