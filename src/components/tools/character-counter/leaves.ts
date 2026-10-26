/**
 * The per-platform character counter pages under
 * `/tools/character-counter/<slug>`.
 *
 * DataForSEO (US, Sep 2026): "twitter character counter" 1,600/mo and "tweet
 * character counter" 1,600 (KD 3), "instagram character counter" 1,000,
 * against 10 for "social media character counter" and 50 for LinkedIn. The
 * platform terms dwarf the generic one, which is the free-tools rule for a
 * split; LinkedIn's 50 is not worth a page.
 *
 * Server-safe on purpose (no `'use client'`): the leaves, the hub and
 * `cross-links.ts` read it.
 */
import { PLATFORM_TEXT_LIMITS } from '@/lib/platforms/common/text-validations';
import { countingRules } from '@/lib/platforms/common/weighted-count';
import { HASHTAG_RULES } from '@/components/tools/hashtag-generator/hashtag-rules';

export type CounterLeafPlatform = 'x' | 'instagram';

export interface CounterLeaf {
  platform: CounterLeafPlatform;
  /** URL segment, and the `tools.characterCounterLeaf.<slug>` message key.
   *  X is `twitter`: the search term people type, as on the other tools. */
  slug: string;
}

export const COUNTER_LEAVES: CounterLeaf[] = [
  { platform: 'x', slug: 'twitter' },
  { platform: 'instagram', slug: 'instagram' },
];

export const counterLeafPath = (leaf: CounterLeaf) => `/tools/character-counter/${leaf.slug}`;

export function counterLeafFor(platform: string): CounterLeaf | undefined {
  return COUNTER_LEAVES.find((leaf) => leaf.platform === platform);
}

/**
 * Every number a leaf's copy may interpolate. `{limit}` is the platform's
 * text limit from the rules file; X adds its weights and the flat link cost,
 * Instagram its hashtag cap (cited in `hashtag-rules.ts`).
 * `test/unit/character-counter-leaves.test.ts` holds every placeholder in the
 * leaf copy to a key this returns, and the copy to typing no number itself.
 */
export function counterParams(platform: CounterLeafPlatform, locale = 'en'): Record<string, string | number> {
  const params: Record<string, string | number> = {
    limit: PLATFORM_TEXT_LIMITS[platform].toLocaleString(locale),
  };
  const counting = countingRules(platform);
  if (counting) {
    params.url = counting.transformedUrlLength;
    params.heavy = counting.defaultWeight;
    params.light = counting.lightWeight;
    // How many heavy characters (CJK, emoji) fit in one post.
    params.heavyChars = Math.floor(PLATFORM_TEXT_LIMITS[platform] / counting.defaultWeight);
  }
  if (platform === 'instagram') {
    params.hashtagMax = HASHTAG_RULES.instagram.max ?? '';
  }
  return params;
}
