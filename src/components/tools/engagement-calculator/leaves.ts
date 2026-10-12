/**
 * The per-platform engagement calculator pages under
 * `/tools/engagement-calculator/<slug>`.
 *
 * A leaf exists for a platform with real search demand AND a published
 * benchmark (DataForSEO US, Sep 2026): "instagram engagement rate calculator"
 * 2,400/mo, "tiktok engagement rate calculator" 1,000, "linkedin engagement
 * rate calculator" 110. YouTube has 260 but no leaf, because `benchmarks.ts`
 * has no rate for it, and a YouTube page that could not score the number it
 * calculates would be the old invented-tiers bug with a URL.
 *
 * Server-safe on purpose (no `'use client'`): the hub, the leaves and
 * `cross-links.ts` all read it on the server.
 */
import { benchmarkFor, type Denominator, type Platform } from './benchmarks';

export interface EngagementLeaf {
  platform: Platform;
  /** URL segment, and the `tools.engagementCalculatorLeaf.<slug>` message key. */
  slug: string;
  /** The denominator the page opens on. Must have a benchmark. */
  denominator: Denominator;
}

export const ENGAGEMENT_LEAVES: EngagementLeaf[] = [
  { platform: 'instagram', slug: 'instagram', denominator: 'followers' },
  { platform: 'tiktok', slug: 'tiktok', denominator: 'followers' },
  // LinkedIn is not measured by followers in either study; reach is Buffer's.
  { platform: 'linkedin', slug: 'linkedin', denominator: 'reach' },
];

export const leafPath = (leaf: EngagementLeaf) => `/tools/engagement-calculator/${leaf.slug}`;

export function leafFor(platform: string): EngagementLeaf | undefined {
  return ENGAGEMENT_LEAVES.find((leaf) => leaf.platform === platform);
}

/** Every leaf's opening pair must be scoreable; asserted in the unit tests. */
export const leafBenchmark = (leaf: EngagementLeaf) => benchmarkFor(leaf.platform, leaf.denominator);
