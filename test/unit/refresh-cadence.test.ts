import fs from 'fs';
import path from 'path';

import { refreshCadence, REFRESH_TIERS, METRICS_MAX_AGE_DAYS, isCheckpointDue, usesCheckpoints, X_CHECKPOINT_DAYS } from '@/lib/metrics/refresh-cadence';

/**
 * What the Performance card promises has to be what the cron does.
 *
 * The cron ticks every 6 hours, so "syncs every 6 hours" is the obvious caption
 * and it is wrong for most posts: `REFRESH_TIERS` refreshes a two-day-old post
 * on every tick and a three-week-old post once every three days, and past
 * `METRICS_MAX_AGE_DAYS` it stops refreshing the post at all. A flat caption
 * would tell a reader their frozen counter is about to move.
 *
 * The tiers therefore live in ONE module that both sides import — the client
 * cannot import `metrics-refresh-service` (firebase-admin), which is what would
 * otherwise force a second copy of the numbers.
 */

const ago = (days: number) => new Date(Date.now() - days * 86_400_000);

describe('refreshCadence follows the cron ladder', () => {
  it('promises every 6 hours only inside the first tier', () => {
    expect(refreshCadence(ago(0.5))).toBe('sixHourly');
    expect(refreshCadence(ago(1.9))).toBe('sixHourly');
  });

  it('drops to daily past two days', () => {
    expect(refreshCadence(ago(2.1))).toBe('daily');
    expect(refreshCadence(ago(6.9))).toBe('daily');
  });

  it('drops to every three days past a week', () => {
    expect(refreshCadence(ago(7.1))).toBe('everyThreeDays');
    expect(refreshCadence(ago(29))).toBe('everyThreeDays');
  });

  it('says it has stopped once the post ages out of the working set', () => {
    // The distinction that matters to a reader staring at a number that will
    // never move again. Slow and stopped are not the same fact.
    expect(refreshCadence(ago(METRICS_MAX_AGE_DAYS))).toBe('ended');
    expect(refreshCadence(ago(60))).toBe('ended');
  });

  it('claims nothing when there is no publish date', () => {
    expect(refreshCadence(null)).toBeNull();
    expect(refreshCadence(undefined)).toBeNull();
  });
});

describe('the tier ladder has exactly one home', () => {
  const service = fs.readFileSync(
    path.join(process.cwd(), 'src/lib/services/metrics-refresh-service.ts'),
    'utf8'
  );

  it('the cron imports the tiers rather than declaring its own', () => {
    // A second copy would let the caption promise a cadence the cron does not
    // keep, and nothing would fail until a user noticed.
    expect(service).toContain("from '@/lib/metrics/refresh-cadence'");
    expect(service).not.toMatch(/const REFRESH_TIERS\s*:/);
  });

  it('still exposes the three bands the caption maps onto', () => {
    expect(REFRESH_TIERS).toHaveLength(3);
    expect(REFRESH_TIERS[0].minIntervalMs).toBe(0);
  });
});

describe('X posts follow checkpoints, not the ladder, on every plan', () => {
  // X bills every post a read returns, so an X post is read once, at 3 days,
  // and never again; the ladder would read it about 15 times.

  const at = (days: number, from: Date) => new Date(from.getTime() + days * 86_400_000);

  it('applies to every X post and nothing else', () => {
    // Every plan, paid included: X bills every read, whoever pays for the account.
    expect(usesCheckpoints('x')).toBe(true);
    expect(usesCheckpoints('linkedin')).toBe(false);
    expect(usesCheckpoints(undefined)).toBe(false);
  });

  it('reads an X post once, at three days, and never again', () => {
    // X bills every read, and the day 1/3/7 checkpoints are where free accounts spend it.
    expect(X_CHECKPOINT_DAYS).toEqual([3]);
    const published = new Date('2026-10-01T00:00:00Z');
    expect(isCheckpointDue(published, undefined, at(1.01, published))).toBe(false);
    expect(isCheckpointDue(published, undefined, at(2.9, published))).toBe(false);
    expect(isCheckpointDue(published, undefined, at(3.01, published))).toBe(true);
    expect(isCheckpointDue(published, at(3.01, published), at(20, published))).toBe(false);
    // A missed tick still catches it once.
    expect(isCheckpointDue(published, undefined, at(10, published))).toBe(true);
  });

  it('captions the schedule the cron keeps', () => {
    expect(refreshCadence(ago(2), new Date(), { checkpoints: true })).toBe('checkpoints');
    expect(refreshCadence(ago(8), new Date(), { checkpoints: true })).toBe('checkpointsEnded');
  });
});
