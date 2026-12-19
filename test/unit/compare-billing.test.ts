import { COMPETITOR_BILLING } from '@/lib/compare';

/**
 * The /compare table shows `price`, but the weekly content-facts check reads
 * `billing` (the full sourced line). A figure in `price` that `billing` does
 * not hold would be a price nothing re-checks.
 */
describe('COMPETITOR_BILLING', () => {
  it.each(COMPETITOR_BILLING.map((r) => [r.name, r] as const))('%s: price quotes only figures its billing line holds', (_, row) => {
    for (const lc of ['en', 'es'] as const) {
      const figures = row.price[lc].match(/\d+/g) ?? [];
      expect(figures.length).toBeGreaterThan(0);
      for (const n of figures) expect(row.billing[lc]).toMatch(new RegExp(`(^|\\D)${n}(\\D|$)`));
    }
  });

  it('keeps billing as the first en string of each row, which the facts check reads', () => {
    for (const row of COMPETITOR_BILLING) expect(Object.keys(row).indexOf('billing')).toBeLessThan(Object.keys(row).indexOf('per'));
  });
});
