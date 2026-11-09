import rules from '@/lib/platforms/common/platform-rules.json';
import { platformSettingFields } from '@/lib/posts/draft-input';
import {
  PLATFORM_SPECS,
  isMediaRequired,
  isTextRequired,
  type MediaSpec,
  type MediaType,
} from '@/lib/platforms/common/media-specs';
import { isGatedPlatform } from '@/lib/platforms/gated';

/**
 * `GET /api/v1/platforms`: what each platform accepts, for code that writes
 * the post itself.
 *
 * Everything comes from `platform-rules.json`, the file the publishers, the
 * composer, the MCP server and `/docs/platforms` already read, so this answer
 * cannot disagree with what a publish enforces. It is static: no account, no
 * Firestore, the same bytes for every caller until the rules change.
 */

const TEXT_LIMITS = rules.textLimits as Record<string, number>;
const DERIVED_TITLE_LIMITS = rules.derivedTitleLimits as Record<string, number>;
const DAILY_CAPS = rules.dailyPostCaps as Record<'free' | 'paid', Record<string, number>>;
const MENTIONS = rules.mentions as Record<string, { links: string; maxPerPost?: number }>;
const GRAPHEME_COUNTED = rules.graphemeCounted as string[];
// Mastodon is graphemes with every link at 23: a link's flat cost is what
// `weighted` tells a caller to account for.
const WEIGHTED = [
  ...Object.keys(rules.textCounting as Record<string, unknown>),
  ...Object.keys(rules.graphemeUrlLength as Record<string, unknown>),
];

export interface PublicPlatformMedia {
  extensions: string[];
  mimeTypes: string[];
  maxSizeBytes: number;
  maxItems: number;
  maxDurationSeconds: number | null;
  aspectRatios: string[];
}

export interface PublicPlatform {
  object: 'platform';
  id: string;
  name: string;
  text: {
    limit: number | null;
    required: boolean;
    /** False where media alone publishes (X, Facebook, Instagram, Threads, TikTok). */
    requiredWithMedia: boolean;
    /** `weighted`: a link is 23 (X: most emoji 2 as well; Mastodon: graphemes otherwise). `graphemes`: what a person sees as one character. */
    counting: 'weighted' | 'graphemes' | 'characters';
  };
  media: {
    required: boolean;
    maxItems: number;
    canMixImageAndVideo: boolean;
    types: Partial<Record<MediaType, PublicPlatformMedia>>;
  };
  /** Posts per account per rolling 24 hours, on the free and paid plans. */
  dailyPostCap: { free: number | null; paid: number | null };
  mentions: { links: string; maxPerPost: number | null };
  /** A title the platform derives from the text when none is set (YouTube), and its limit. */
  derivedTitleLimit: number | null;
  /** The per-post settings this platform takes, as the composer shows them. */
  settings: ReturnType<typeof platformSettingFields>;
}

function media(spec: MediaSpec): PublicPlatformMedia {
  return {
    extensions: spec.extensions,
    mimeTypes: [...new Set(spec.mimeTypes)],
    maxSizeBytes: spec.maxSizeBytes,
    maxItems: spec.maxItemsPerPost,
    maxDurationSeconds: spec.maxDurationSeconds ?? null,
    aspectRatios: spec.aspectRatios ?? [],
  };
}

export function publicPlatforms(): PublicPlatform[] {
  // A gated platform (`gated.ts`) is not announced to anyone: the answer is
  // static, the same for every caller, so it cannot be shown to testers only.
  return Object.entries(PLATFORM_SPECS).filter(([id]) => !isGatedPlatform(id)).map(([id, spec]) => ({
    object: 'platform',
    id,
    name: spec.displayName,
    text: {
      limit: TEXT_LIMITS[id] ?? null,
      required: isTextRequired(id),
      requiredWithMedia: isTextRequired(id, { hasMedia: true }),
      counting: WEIGHTED.includes(id) ? 'weighted' : GRAPHEME_COUNTED.includes(id) ? 'graphemes' : 'characters',
    },
    media: {
      required: isMediaRequired(id),
      maxItems: spec.maxTotalItems,
      canMixImageAndVideo: spec.canMixImageAndVideo,
      types: Object.fromEntries(
        Object.entries(spec.mediaTypes)
          .filter((entry): entry is [string, MediaSpec] => !!entry[1])
          .map(([type, s]) => [type, media(s)]),
      ),
    },
    dailyPostCap: { free: DAILY_CAPS.free[id] ?? null, paid: DAILY_CAPS.paid[id] ?? null },
    mentions: { links: MENTIONS[id]?.links ?? 'none', maxPerPost: MENTIONS[id]?.maxPerPost ?? null },
    derivedTitleLimit: DERIVED_TITLE_LIMITS[id] ?? null,
    settings: platformSettingFields(id),
  }));
}
