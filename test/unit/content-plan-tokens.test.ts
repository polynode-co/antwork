import fs from 'fs';
import path from 'path';
import { PLANS } from '@/lib/billing/entitlements';

/**
 * Compare pages and blog posts quote Antwork's plans through `{{proPrice}}`-style
 * tokens (filled from `PLANS` by src/lib/developers-api-facts.ts), never as
 * typed numbers: a typed price stays on the page after billing changes, which
 * is exactly the stale claim scripts/content-facts exists to catch elsewhere.
 */

const DIRS = ['content/compare', 'content/blog', 'content/developers'];

function mdxFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? mdxFiles(p) : /\.mdx$/.test(e.name) ? [p] : [];
  });
}

describe('content quotes Antwork plans through tokens', () => {
  const plans = [
    ['Pro', PLANS.builder.monthlyUsd],
    ['Business', PLANS.business.monthlyUsd],
    ['Scale', PLANS.scale.monthlyUsd],
    ['Agency', PLANS.agency.monthlyUsd],
  ] as const;

  it.each(plans)('never types the %s price next to Antwork', (plan, usd) => {
    const typed = new RegExp(`Antwork[^.|\\n]{0,40}?\\b${plan}\\b[^.|\\n]{0,20}?(\\$${usd}\\b|\\b${usd} \\$)`);
    const hits = DIRS.flatMap((d) => mdxFiles(path.join(process.cwd(), d)))
      .flatMap((f) =>
        fs
          .readFileSync(f, 'utf8')
          .split('\n')
          .map((line, i) => (typed.test(line) ? `${path.relative(process.cwd(), f)}:${i + 1}` : null)),
      )
      .filter(Boolean);
    expect(hits).toEqual([]);
  });
});

it('knows each plan price', () => {
  for (const p of [PLANS.builder, PLANS.business, PLANS.scale, PLANS.agency]) expect(p.monthlyUsd).toBeGreaterThan(0);
  expect(new RegExp(`Antwork[^.|\\n]{0,40}?\\bBusiness\\b[^.|\\n]{0,20}?(\\$${PLANS.business.monthlyUsd}\\b)`).test(`Antwork Business is $${PLANS.business.monthlyUsd} a month`)).toBe(true);
});
