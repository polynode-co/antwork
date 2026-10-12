/**
 * Alt text: a description of an image for people who cannot see it.
 *
 * It belongs to the media item, not the post: it is stored as `altText` on the
 * image's `media` library doc, and every post that attaches that image sends
 * it. One home, edited from the media library or from an image in compose.
 *
 * Client-safe on purpose (no admin imports): the editor reads the same limits
 * the publishers enforce, so the warning a person sees is the refusal they
 * would otherwise get at publish time.
 */

/**
 * The longest alt text we store. X and Instagram take 1000, and nothing we
 * publish to takes less except Pinterest, which is refused per post below
 * rather than capping everyone at 500.
 */
export const ALT_TEXT_MAX_LENGTH = 1000

/**
 * Platforms that receive alt text, and the documented cap for each.
 *
 * - X: `POST /2/media/metadata`, `alt_text.text` ≤ 1000.
 * - Instagram: `alt_text` on image containers (feed and carousel images; not
 *   stories or reels), ≤ 1000.
 * - Pinterest: `alt_text` on `POST /v5/pins`, ≤ 500.
 * - LinkedIn: `altText` on `/rest/posts` image content, ≤ 4086.
 * - Facebook: `alt_text_custom` on `/{page}/photos`. No cap is documented, so
 *   the storage cap is the only one.
 *
 * Threads, TikTok and YouTube take no alt text through the APIs we use.
 */
export const ALT_TEXT_PLATFORM_LIMITS = {
  x: 1000,
  instagram: 1000,
  pinterest: 500,
  linkedin: 4086,
  facebook: ALT_TEXT_MAX_LENGTH,
} as const

export type AltTextPlatform = keyof typeof ALT_TEXT_PLATFORM_LIMITS

const PLATFORM_NAMES: Record<AltTextPlatform, string> = {
  x: 'X',
  instagram: 'Instagram',
  pinterest: 'Pinterest',
  linkedin: 'LinkedIn',
  facebook: 'Facebook',
}

/**
 * The stored form of what someone typed: trimmed, and `null` for nothing.
 * Returns `undefined` for a value that is not text at all, so a caller can
 * tell "clear it" from "that was not a valid request".
 */
export function normalizeAltText(value: unknown): string | null | undefined {
  if (value === null) return null
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

/** The platforms whose cap this text exceeds. */
export function altTextPlatformsOverLimit(text: string): AltTextPlatform[] {
  const length = text.trim().length
  return (Object.keys(ALT_TEXT_PLATFORM_LIMITS) as AltTextPlatform[]).filter(
    (platform) => length > ALT_TEXT_PLATFORM_LIMITS[platform]
  )
}

/**
 * Why a platform would refuse this alt text, or null when it would not.
 * The publisher throws this as a pre-flight refusal rather than truncating:
 * a cut-off description is a wrong description.
 */
export function altTextProblem(platform: AltTextPlatform, text: string): string | null {
  const limit = ALT_TEXT_PLATFORM_LIMITS[platform]
  const length = text.trim().length
  if (length <= limit) return null
  return (
    `An image's alt text is ${length} characters, and ${PLATFORM_NAMES[platform]} accepts at most ${limit}. ` +
    'Shorten it in the media library and publish again.'
  )
}
