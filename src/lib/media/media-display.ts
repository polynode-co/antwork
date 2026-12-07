import { isStorageDownloadUrl } from '@/lib/media/storage-origin'

/**
 * Pure display helpers for the media library.
 *
 * Extracted from the page because each one was inline and duplicated: the URL
 * resolution below existed twice, character for character, once for the image
 * branch and once for the video branch, so a fix to one silently missed the
 * other.
 */

export type MediaKind = 'image' | 'video' | 'document' | 'other'

export interface MediaFileLike {
  id: string
  url: string
  name: string
  type: MediaKind
  size: number
  uploadedAt: Date
  usedInPosts: number
  /** Video length recorded at upload, when it was. */
  durationSeconds?: number
}

/**
 * What a file actually is, regardless of what its document claims.
 *
 * Older media docs — and some MCP and server paths — saved `type` as 'other' or
 * omitted it, so trusting the field alone rendered PNGs as generic file icons.
 * The filename and URL are the reliable signals.
 */
export function resolveMediaKind(file: { type?: string; name?: string; url?: string }): MediaKind {
  if (file.type === 'image' || file.type === 'video' || file.type === 'document') {
    return file.type
  }
  const name = (file.name || '').toLowerCase()
  const url = (file.url || '').toLowerCase()
  const matches = (pattern: RegExp) => pattern.test(name) || pattern.test(url)

  if (matches(/\.pdf(\?|$)/)) return 'document'
  if (matches(/\.(mp4|mov|avi|webm|m4v)(\?|$)/)) return 'video'
  if (matches(/\.(jpe?g|png|gif|webp|avif|apng)(\?|$)/)) return 'image'
  return 'other'
}

/**
 * The URL to actually render.
 *
 * Firebase Storage URLs go through our image proxy because the direct CDN links
 * expire and start 403ing. A URL that is ALREADY a proxy link must be passed
 * through untouched — double-wrapping produces a proxy of a proxy, which the
 * endpoint cannot resolve.
 */
export function mediaDisplayUrl(url: string): string {
  if (!url) return ''
  const isProxied = url.includes('/api/image/proxy-external') || url.includes('/api/image/proxy')
  if (isProxied) {
    // Absolute and root-relative are both already fetchable. The original
    // wrote `url.startsWith('http') ? url : '/' + url`, which turned
    // `/api/image/proxy?...` into `//api/image/proxy?...` — a protocol-relative
    // URL, so the browser went looking for a host called `api`.
    if (url.startsWith('http') || url.startsWith('/')) return url
    return `/${url}`
  }
  if (isStorageDownloadUrl(url)) {
    return `/api/image/proxy?url=${encodeURIComponent(url)}`
  }
  return url
}

/** Human file size. Returns null for 0, which means "we never recorded one". */
export function formatBytes(bytes: number): string | null {
  if (!bytes || bytes <= 0) return null
  const units = ['B', 'KB', 'MB', 'GB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value >= 10 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`
}

/** A clip length as `0:24` or `1:02:05`. Null when there is nothing to show. */
export function formatDuration(seconds: number | undefined): string | null {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) return null
  const total = Math.max(1, Math.round(seconds))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = String(total % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}

/**
 * The format as a short uppercase label (`JPG`, `MP4`, `PDF`), from the file
 * name, then the URL, then the kind. `jpeg` reads as `JPG`, the way people say it.
 */
export function mediaFormatLabel(file: { name?: string; url?: string }, kind: MediaKind): string {
  const extOf = (value: string | undefined) => {
    const match = /\.([a-z0-9]{2,5})(?:\?|#|$)/i.exec(value || '')
    return match ? match[1].toUpperCase() : null
  }
  const ext = extOf(file.name) ?? extOf(file.url)
  if (ext) return ext === 'JPEG' ? 'JPG' : ext
  if (kind === 'video') return 'MP4'
  if (kind === 'document') return 'PDF'
  return kind === 'image' ? 'IMG' : 'FILE'
}

export type MediaGroupKey = 'today' | 'thisWeek' | 'earlier'

/**
 * Which dated bucket a file belongs to, relative to `now`.
 *
 * Compared on calendar days rather than elapsed hours: a file uploaded at 23:50
 * is "today" until midnight, not for the next 24 hours.
 */
export function mediaGroupFor(uploadedAt: Date, now: Date = new Date()): MediaGroupKey {
  const startOfDay = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())
  const days = Math.floor((startOfDay(now) - startOfDay(uploadedAt)) / 86_400_000)
  if (days <= 0) return 'today'
  if (days < 7) return 'thisWeek'
  return 'earlier'
}

/** Groups in display order, empty buckets omitted. */
export function groupMediaByDate<T extends { uploadedAt: Date }>(
  files: T[],
  now: Date = new Date()
): Array<{ key: MediaGroupKey; files: T[] }> {
  const order: MediaGroupKey[] = ['today', 'thisWeek', 'earlier']
  const buckets = new Map<MediaGroupKey, T[]>()
  for (const file of files) {
    const key = mediaGroupFor(file.uploadedAt, now)
    const bucket = buckets.get(key)
    if (bucket) bucket.push(file)
    else buckets.set(key, [file])
  }
  return order
    .filter((key) => buckets.has(key))
    .map((key) => ({ key, files: buckets.get(key) as T[] }))
}

/**
 * Where to park a silent video so its still frame says something.
 *
 * Frame zero is the wrong answer for anything with an intro. The product video
 * opens on two seconds of empty cream while the logo fades up, so a seek to
 * 10ms — which is what this used to do — painted a blank rectangle that read as
 * "the video did not load". A tenth of the way in, clamped to between half a
 * second and two seconds, lands after a fade and before the first cut on
 * everything we serve.
 *
 * A duration we cannot read (a stream, a video whose metadata lies) falls back
 * to the old nudge: still better than nothing, since some browsers paint
 * nothing at all until something seeks.
 */
export function posterFrameTime(duration: number): number {
  if (!Number.isFinite(duration) || duration <= 0) return 0.01
  if (duration <= 1) return duration / 2
  return Math.min(Math.max(duration * 0.1, 0.5), 2)
}

/**
 * Seek a freshly loaded video to its poster frame. Pass as `onLoadedMetadata`.
 *
 * Only ever moves a video sitting at zero, so it cannot fight one the user has
 * already started. Seeking this far in needs the source to honour Range
 * requests — see `src/lib/media/range.ts`.
 */
export function seekToPosterFrame(event: { currentTarget: HTMLVideoElement }): void {
  const video = event.currentTarget
  if (video.currentTime === 0) video.currentTime = posterFrameTime(video.duration)
}
