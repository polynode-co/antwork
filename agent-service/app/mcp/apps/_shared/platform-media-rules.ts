/* GENERATED FILE — do not edit. Source: src/lib/platforms/common/platform-rules.json. Regenerate with `npm run platform-rules`. */

export interface PlatformMediaRule {
  displayName: string;
  /** "media": an image or a video; "video": only a video; null: optional. */
  requires: "media" | "video" | null;
  maxTotalItems: number | null;
}

export const PLATFORM_MEDIA_RULES: Record<string, PlatformMediaRule> = {
  facebook: { displayName: "Facebook", requires: null, maxTotalItems: 10 },
  instagram: { displayName: "Instagram", requires: "media", maxTotalItems: 10 },
  linkedin: { displayName: "LinkedIn", requires: null, maxTotalItems: 9 },
  pinterest: { displayName: "Pinterest", requires: "media", maxTotalItems: 1 },
  threads: { displayName: "Threads", requires: null, maxTotalItems: 20 },
  tiktok: { displayName: "TikTok", requires: "video", maxTotalItems: 1 },
  x: { displayName: "X (Twitter)", requires: null, maxTotalItems: 4 },
  youtube: { displayName: "YouTube", requires: "video", maxTotalItems: 1 },
};

/** Platforms that publish without any text. */
export const CAPTION_OPTIONAL: readonly string[] = ["tiktok"];
