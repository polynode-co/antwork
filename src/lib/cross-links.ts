/**
 * Socials <-> tools internal links (#590).
 *
 * A tool covers a platform when that platform is in the tool's own data: the
 * best-time leaf exists, the counter knows its text limit, the size guide has a
 * tab for it, the calculator has a published benchmark for it. Nothing here is
 * a hand-typed list of pairs, so a link can only point at something that
 * exists. Server-only in practice: it pulls in every tool's data.
 *
 * Every href here is asserted against the route tree and the redirect list in
 * `test/unit/cross-links.test.ts`.
 */

import {
  PLATFORM_ORDER as BEST_TIME_PLATFORMS,
  PLATFORM_SLUG as BEST_TIME_SLUG,
  type Platform as BestTimePlatform,
} from '@/components/tools/best-time-to-post/platform-data';
import {
  BENCHMARKS,
  type Platform as BenchmarkPlatform,
} from '@/components/tools/engagement-calculator/benchmarks';
import { leafFor, leafPath } from '@/components/tools/engagement-calculator/leaves';
import {
  GUIDE_PLATFORMS,
  sizeGuideHref,
  type Platform as SizeGuidePlatform,
} from '@/components/tools/image-size-guide/size-data';
import { PLATFORM_TEXT_LIMITS } from '@/lib/platforms/common/text-validations';
import { counterLeafFor, counterLeafPath } from '@/components/tools/character-counter/leaves';

// ------------------------------------------------------------ socials <-> tools

/**
 * The `/socials` pages, by platform key, in the order the socials hub lists
 * them. A key is the URL segment except where `socialsPath` says otherwise
 * (`google_business` is `/socials/google-business-profile`).
 */
export const SOCIAL_SLUGS = [
  'linkedin', 'x', 'instagram', 'facebook', 'youtube', 'tiktok', 'threads', 'pinterest',
  'bluesky', 'mastodon', 'discord', 'telegram', 'google_business', 'slack',
] as const;
export type SocialSlug = (typeof SOCIAL_SLUGS)[number];

/** The tools whose content is per platform. The font generator is not. */
export type PlatformTool =
  | 'best-time-to-post'
  | 'character-counter'
  | 'image-size-guide'
  | 'engagement-calculator';

export const PLATFORM_TOOLS: PlatformTool[] = [
  'best-time-to-post', 'character-counter', 'image-size-guide', 'engagement-calculator',
];

/** The best-time and benchmark data call X `twitter`; everything else says `x`. */
const toDataKey = (slug: SocialSlug) => (slug === 'x' ? 'twitter' : slug);

function covers(tool: PlatformTool, slug: SocialSlug): boolean {
  switch (tool) {
    case 'best-time-to-post':
      return BEST_TIME_PLATFORMS.includes(toDataKey(slug) as BestTimePlatform);
    case 'character-counter':
      return slug in PLATFORM_TEXT_LIMITS;
    case 'image-size-guide':
      return (GUIDE_PLATFORMS as string[]).includes(slug);
    case 'engagement-calculator': {
      const entry = BENCHMARKS[toDataKey(slug) as BenchmarkPlatform];
      return !!entry && Object.keys(entry).length > 0;
    }
  }
}

export interface ToolLink {
  tool: PlatformTool;
  href: string;
}

/** The most specific page of a tool for one platform: its leaf, when it has one. */
function hrefFor(tool: PlatformTool, slug: SocialSlug): string {
  if (tool === 'best-time-to-post') {
    return `/tools/best-time-to-post/${BEST_TIME_SLUG[toDataKey(slug) as BestTimePlatform]}`;
  }
  if (tool === 'image-size-guide') return sizeGuideHref(slug as SizeGuidePlatform);
  if (tool === 'character-counter') {
    const leaf = counterLeafFor(slug);
    if (leaf) return counterLeafPath(leaf);
  }
  if (tool === 'engagement-calculator') {
    const leaf = leafFor(toDataKey(slug));
    if (leaf) return leafPath(leaf);
  }
  return `/tools/${tool}`;
}

/** The tool pages to link from `/socials/<slug>`, most specific first. The
 *  best-time, image-size, engagement and character-counter tools have a leaf
 *  per platform (some or all), so they link that. */
export function toolsForPlatform(slug: SocialSlug): ToolLink[] {
  return PLATFORM_TOOLS.filter((tool) => covers(tool, slug)).map((tool) => ({
    tool,
    href: hrefFor(tool, slug),
  }));
}

/** The `/socials/<slug>` pages a tool's own page links back to. */
export function platformsForTool(tool: PlatformTool): SocialSlug[] {
  return SOCIAL_SLUGS.filter((slug) => covers(tool, slug));
}
