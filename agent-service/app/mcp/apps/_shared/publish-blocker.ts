import { CAPTION_OPTIONAL, PLATFORM_MEDIA_RULES } from "./platform-media-rules";
import { textLimitFor } from "./platform-text-limits";

// Only a URL that is recognisably NOT a video can fail the video rule here. A
// URL with no usable extension is left to the server, which looks its type up
// in the media library — guessing would disable the button on a real video.
export function isKnownNonVideo(url: string): boolean {
  return /\.(jpe?g|png|gif|webp|avif|heic|pdf)(\?|$)/i.test(url);
}

/**
 * Why this post cannot be scheduled or published yet, or null.
 *
 * The same checks as the composer's validation bar and the server's
 * `_publish_blockers`, run here so the button says why it is disabled instead
 * of the user finding out from a refusal. X's limit is left to the server:
 * it counts weighted characters (a link is 23), and a third copy of that
 * counter is how the three would come to disagree.
 */
export function publishBlocker(
  platform: string,
  text: string,
  mediaUrls: string[],
  settings: Record<string, unknown>,
): string | null {
  const p = (platform || "").toLowerCase();
  const rule = PLATFORM_MEDIA_RULES[p];
  const name = rule?.displayName || platform;
  if (!text.trim() && !CAPTION_OPTIONAL.includes(p)) return `${name} needs some text.`;
  const limit = textLimitFor(p);
  if (limit && p !== "x" && [...text].length > limit) {
    return `Over ${name}'s ${limit}-character limit.`;
  }
  if (rule?.requires === "video" && mediaUrls.every(isKnownNonVideo)) return `${name} needs a video.`;
  if (rule?.requires === "media" && mediaUrls.length === 0) return `${name} needs an image or a video.`;
  if (p === "tiktok" && !settings.privacyLevel) {
    return "Choose who can see this video in TikTok settings.";
  }
  return null;
}
