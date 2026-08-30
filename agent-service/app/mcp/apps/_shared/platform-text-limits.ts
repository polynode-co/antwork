/* GENERATED FILE — do not edit. Source: src/lib/platforms/common/platform-rules.json. Regenerate with `npm run platform-rules`. */

export const PLATFORM_TEXT_LIMITS: Record<string, number> = {
  facebook: 63206,
  instagram: 2200,
  linkedin: 3000,
  pinterest: 800,
  threads: 500,
  tiktok: 2200,
  x: 280,
  youtube: 5000,
};

/** The limit for a platform, or null when it has none we enforce. */
export function textLimitFor(platform: string): number | null {
  return PLATFORM_TEXT_LIMITS[platform] ?? null;
}
