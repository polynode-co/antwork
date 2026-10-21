import { resolveMediaKind } from '@/lib/media/media-display'

/**
 * What kind of post this was, from the only thing the post document reliably
 * records: its media URLs.
 *
 * There is no stored format. A reel, a carousel and a photo are all a list of
 * URLs on the document, so the format is read off the list: more than one item
 * is a carousel, a video file anywhere makes it a video, one image is an image,
 * none is text. YouTube and TikTok only publish video, so their posts are video
 * whatever the URL looks like (a library item can be a signed URL with no
 * extension).
 *
 * A carousel that mixes a video in is still a carousel: on Instagram and
 * LinkedIn it is published as one, and that is what the reader means by it.
 */
export type PostFormat = 'text' | 'image' | 'carousel' | 'video'

const VIDEO_ONLY = new Set(['youtube', 'tiktok'])

export function derivePostFormat(platform: string, mediaUrls: readonly string[] | null | undefined): PostFormat {
  const urls = (mediaUrls ?? []).filter((u) => typeof u === 'string' && u.trim() !== '')
  if (VIDEO_ONLY.has(platform)) return 'video'
  if (urls.length === 0) return 'text'
  if (urls.length > 1) return 'carousel'
  return resolveMediaKind({ url: urls[0] }) === 'video' ? 'video' : 'image'
}

/** The first media item when it is an image, for a card's thumbnail. */
export function firstImageUrl(mediaUrls: readonly string[] | null | undefined): string | undefined {
  const first = (mediaUrls ?? []).find((u) => typeof u === 'string' && u.trim() !== '')
  if (!first) return undefined
  return resolveMediaKind({ url: first }) === 'image' ? first : undefined
}

/** The first media item when it is a video; the card shows a frame of it. */
export function firstVideoUrl(mediaUrls: readonly string[] | null | undefined): string | undefined {
  const first = (mediaUrls ?? []).find((u) => typeof u === 'string' && u.trim() !== '')
  if (!first) return undefined
  return resolveMediaKind({ url: first }) === 'video' ? first : undefined
}
