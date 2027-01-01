import { resolveMediaKind } from '@/lib/media/media-display'
import { isTikTokPhotoPost } from '@/lib/platforms/tiktok/post-url'

/**
 * What kind of post this was, from the only thing the post document reliably
 * records: its media URLs.
 *
 * There is no stored format. A reel, a carousel and a photo are all a list of
 * URLs on the document, so the format is read off the list: more than one item
 * is a carousel, one video is a video, one image is an image, none is text.
 * YouTube only publishes video, so its posts are video whatever the URL looks
 * like. TikTok publishes one video or a set of photos: see `tiktokPostFormat`.
 *
 * A carousel that mixes a video in is still a carousel: on Instagram and
 * LinkedIn it is published as one, and that is what the reader means by it.
 */
export type PostFormat = 'text' | 'image' | 'carousel' | 'video'

const presentUrls = (mediaUrls: readonly string[] | null | undefined) =>
  (mediaUrls ?? []).filter((u) => typeof u === 'string' && u.trim() !== '')

/**
 * A TikTok post's format. Photos when its publish id says so, or when a URL
 * shows an image and none shows a video; otherwise a video, which covers a
 * library item at a signed URL with no extension.
 *
 * `status` is the post's `platformStatus.tiktok` entry.
 */
export function tiktokPostFormat(mediaUrls: readonly string[] | null | undefined, status?: unknown): 'image' | 'carousel' | 'video' {
  const urls = presentUrls(mediaUrls)
  const kinds = urls.map((url) => resolveMediaKind({ url }))
  const photos = isTikTokPhotoPost(status) || (kinds.includes('image') && !kinds.includes('video'))
  if (!photos) return 'video'
  return urls.length > 1 ? 'carousel' : 'image'
}

/** `status` is the post's `platformStatus` entry for `platform`, when it has one. */
export function derivePostFormat(platform: string, mediaUrls: readonly string[] | null | undefined, status?: unknown): PostFormat {
  if (platform === 'youtube') return 'video'
  if (platform === 'tiktok') return tiktokPostFormat(mediaUrls, status)
  const urls = presentUrls(mediaUrls)
  if (urls.length === 0) return 'text'
  if (urls.length > 1) return 'carousel'
  return resolveMediaKind({ url: urls[0] }) === 'video' ? 'video' : 'image'
}

/**
 * The first media item when it is an image, for a card's thumbnail. With the
 * `status` of a TikTok photo post, an item whose URL shows no kind is one too.
 */
export function firstImageUrl(mediaUrls: readonly string[] | null | undefined, status?: unknown): string | undefined {
  const first = presentUrls(mediaUrls)[0]
  if (!first) return undefined
  const kind = resolveMediaKind({ url: first })
  return kind === 'image' || (kind === 'other' && isTikTokPhotoPost(status)) ? first : undefined
}

/** The first media item when it is a video; the card shows a frame of it. */
export function firstVideoUrl(mediaUrls: readonly string[] | null | undefined): string | undefined {
  const first = presentUrls(mediaUrls)[0]
  if (!first) return undefined
  return resolveMediaKind({ url: first }) === 'video' ? first : undefined
}
