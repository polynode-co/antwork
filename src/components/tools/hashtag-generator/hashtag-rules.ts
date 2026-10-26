/**
 * What each platform itself says about hashtags, with the page it says it on.
 *
 * Server-safe on purpose (no `'use client'`): the generator, its page and the
 * Instagram character-counter leaf all read it.
 *
 * Only a number a platform published goes here. `platform-rules.json` carries
 * no hashtag rules (the publishers do not enforce any), so these are cited,
 * not derived, and each one names its source. Where a platform publishes no
 * count (TikTok, LinkedIn, Facebook, as of 2026-10-22) the entry has none and
 * the page says so instead of filling the gap with folklore.
 */

import { PLATFORM_TEXT_LIMITS } from '@/lib/platforms/common/text-validations';
import { NICHES } from './niches';

export type HashtagPlatform = 'instagram' | 'tiktok' | 'x' | 'youtube' | 'linkedin' | 'facebook';

export interface HashtagSource {
  publisher: string;
  title: string;
  url: string;
  /** When the platform published it, as the source dates it. */
  published?: string;
}

export interface HashtagRule {
  /** A hard cap the platform enforces per post. */
  max?: number;
  /** The platform's own recommendation, where it is a recommendation and not a cap. */
  recommended?: number;
  /** YouTube: how many show next to the title. */
  shownByTitle?: number;
  /** YouTube: above this many, every hashtag on the video is ignored. */
  ignoredAbove?: number;
  source?: HashtagSource;
}

export const HASHTAG_PLATFORMS: HashtagPlatform[] = ['instagram', 'tiktok', 'x', 'youtube', 'linkedin', 'facebook'];

export const HASHTAG_RULES: Record<HashtagPlatform, HashtagRule> = {
  instagram: {
    max: 5,
    source: {
      publisher: 'Instagram (@creators)',
      title: 'New hashtag guidance: Instagram will allow up to 5 hashtags in a reel or post',
      url: 'https://www.threads.com/@creators/post/DSalXGPCWM4',
      published: '2025-12',
    },
  },
  x: {
    recommended: 2,
    source: {
      publisher: 'X Help Center',
      title: 'How to use hashtags',
      url: 'https://help.x.com/en/using-x/how-to-use-hashtags',
    },
  },
  youtube: {
    shownByTitle: 3,
    ignoredAbove: 60,
    source: {
      publisher: 'YouTube Help',
      title: 'Find playlists & videos using hashtags',
      url: 'https://support.google.com/youtube/answer/6390658',
    },
  },
  tiktok: {},
  linkedin: {},
  facebook: {},
};

/**
 * How many tags the generator pre-selects for a platform: its cap, else its
 * own recommendation, else YouTube's title row. `undefined` means the
 * platform published no number, and the generator selects everything it
 * found rather than invent one.
 */
export function defaultTagCount(platform: HashtagPlatform): number | undefined {
  const rule = HASHTAG_RULES[platform];
  return rule.max ?? rule.recommended ?? rule.shownByTitle;
}

/**
 * Every number the hashtag page's copy may interpolate, from the data: the
 * cited rules above and the caption limits in `platform-rules.json`. The
 * messages carry `{igMax}`, never a typed 5.
 */
export function hashtagParams(locale = 'en'): Record<string, string | number> {
  return {
    igMax: HASHTAG_RULES.instagram.max ?? '',
    xRecommended: HASHTAG_RULES.x.recommended ?? '',
    ytShown: HASHTAG_RULES.youtube.shownByTitle ?? '',
    ytIgnored: HASHTAG_RULES.youtube.ignoredAbove ?? '',
    igLimit: PLATFORM_TEXT_LIMITS.instagram.toLocaleString(locale),
    tiktokLimit: PLATFORM_TEXT_LIMITS.tiktok.toLocaleString(locale),
    xLimit: PLATFORM_TEXT_LIMITS.x.toLocaleString(locale),
    linkedinLimit: PLATFORM_TEXT_LIMITS.linkedin.toLocaleString(locale),
    niches: NICHES.length,
  };
}
