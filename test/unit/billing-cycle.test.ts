import { resolveBillingCycle } from '@/lib/billing-cycle';

const utc = (iso: string) => new Date(iso);

describe('resolveBillingCycle', () => {
  describe('calendar months (every capped plan today)', () => {
    it('runs from the first of the month to the first of the next', () => {
      const cycle = resolveBillingCycle({ now: utc('2026-08-21T12:00:00Z') });

      expect(cycle.start.toISOString()).toBe('2026-08-01T00:00:00.000Z');
      expect(cycle.end.toISOString()).toBe('2026-09-01T00:00:00.000Z');
    });

    it('does not care when the user signed up', () => {
      // The signup date used to anchor the window. It no longer participates at
      // all, which is what makes "20 posts in August" mean the same thing for
      // every free user.
      const cycle = resolveBillingCycle({
        currentPeriodStart: null,
        now: utc('2026-08-21T12:00:00Z'),
      });

      expect(cycle.start.toISOString()).toBe('2026-08-01T00:00:00.000Z');
    });

    it('rolls over at the month boundary', () => {
      const august = resolveBillingCycle({ now: utc('2026-08-31T23:59:59.999Z') });
      const september = resolveBillingCycle({ now: utc('2026-09-01T00:00:00Z') });

      expect(august.end.toISOString()).toBe('2026-09-01T00:00:00.000Z');
      expect(september.start.toISOString()).toBe('2026-09-01T00:00:00.000Z');
    });

    it('handles February in a leap year', () => {
      const cycle = resolveBillingCycle({ now: utc('2024-02-29T12:00:00Z') });

      expect(cycle.start.toISOString()).toBe('2024-02-01T00:00:00.000Z');
      expect(cycle.end.toISOString()).toBe('2024-03-01T00:00:00.000Z');
    });

    it('crosses the year boundary', () => {
      const cycle = resolveBillingCycle({ now: utc('2026-12-15T00:00:00Z') });

      expect(cycle.start.toISOString()).toBe('2026-12-01T00:00:00.000Z');
      expect(cycle.end.toISOString()).toBe('2027-01-01T00:00:00.000Z');
    });

    it('ignores a currentPeriodStart in the future rather than opening an unstarted window', () => {
      const cycle = resolveBillingCycle({
        currentPeriodStart: utc('2027-01-01T00:00:00Z'),
        now: utc('2026-08-21T12:00:00Z'),
      });

      expect(cycle.start.toISOString()).toBe('2026-08-01T00:00:00.000Z');
    });

    it('ignores an invalid anchor', () => {
      const cycle = resolveBillingCycle({
        currentPeriodStart: new Date('not a date'),
        now: utc('2026-08-21T12:00:00Z'),
      });

      expect(cycle.start.toISOString()).toBe('2026-08-01T00:00:00.000Z');
    });
  });

  // Nothing reaches this branch today: `pro` is uncapped and free users have no
  // Stripe record. It exists so a future capped paid tier resets with its invoice.
  describe('Stripe billing periods', () => {
    it('uses the period start when Stripe provides one', () => {
      const cycle = resolveBillingCycle({
        currentPeriodStart: utc('2026-08-05T00:00:00Z'),
        now: utc('2026-08-21T12:00:00Z'),
      });

      expect(cycle.start.toISOString()).toBe('2026-08-05T00:00:00.000Z');
      expect(cycle.end.toISOString()).toBe('2026-09-05T00:00:00.000Z');
    });

    it('advances a stale period start to the cycle containing now', () => {
      const cycle = resolveBillingCycle({
        currentPeriodStart: utc('2025-12-10T08:00:00Z'),
        now: utc('2026-08-21T12:00:00Z'),
      });

      expect(cycle.start.toISOString()).toBe('2026-08-10T08:00:00.000Z');
      expect(cycle.end.toISOString()).toBe('2026-09-10T08:00:00.000Z');
    });

    it('steps back a month when the anchor day has not been reached yet', () => {
      const cycle = resolveBillingCycle({
        currentPeriodStart: utc('2026-01-20T08:00:00Z'),
        now: utc('2026-08-05T12:00:00Z'),
      });

      expect(cycle.start.toISOString()).toBe('2026-07-20T08:00:00.000Z');
      expect(cycle.end.toISOString()).toBe('2026-08-20T08:00:00.000Z');
    });

    // Native setMonth would roll Jan 31 + 1 month to Mar 2/3, leaving February
    // either overlapping January or missing entirely.
    it('clamps a 31st anchor into February', () => {
      const cycle = resolveBillingCycle({
        currentPeriodStart: utc('2026-01-31T09:00:00Z'),
        now: utc('2026-02-10T00:00:00Z'),
      });

      expect(cycle.start.toISOString()).toBe('2026-01-31T09:00:00.000Z');
      expect(cycle.end.toISOString()).toBe('2026-02-28T09:00:00.000Z');
    });

    it('never gaps or overlaps across a year from a 31st anchor', () => {
      const currentPeriodStart = utc('2026-01-31T09:00:00Z');
      let previousEnd: Date | null = null;

      for (let month = 1; month < 15; month++) {
        const now = new Date(Date.UTC(2026, month, 15, 0, 0, 0));
        const cycle = resolveBillingCycle({ currentPeriodStart, now });

        expect(cycle.start.getTime()).toBeLessThanOrEqual(now.getTime());
        expect(cycle.end.getTime()).toBeGreaterThan(now.getTime());

        if (previousEnd) {
          // No instant may belong to two cycles, and none to zero.
          expect(cycle.start.getTime()).toBe(previousEnd.getTime());
        }
        previousEnd = cycle.end;
      }
    });
  });

  // Cloud Run is UTC so production agreed with itself, but the old last-resort
  // used server-local `new Date(y, m, 1)` and was untestable anywhere else.
  it('is independent of the process timezone', () => {
    const original = process.env.TZ;
    const args = { now: utc('2026-08-01T00:30:00Z') };

    process.env.TZ = 'UTC';
    const inUtc = resolveBillingCycle(args);

    process.env.TZ = 'Pacific/Auckland';
    const inAuckland = resolveBillingCycle(args);

    process.env.TZ = original;

    expect(inAuckland.start.toISOString()).toBe(inUtc.start.toISOString());
    expect(inAuckland.end.toISOString()).toBe(inUtc.end.toISOString());
  });
});
