import type { PlatformError, ScheduledPost, SocialAccount } from '@/types/database'
import { getPostOverallStatus, getPostPlatformAccounts, isPdfUrl, isVideoUrl } from '@/components/posts/shared/table-utils'

/**
 * The pure half of the post details page (`/workspace/[id]/posts/[postId]`,
 * Pencil `o8CNN`, `OPCda`, `zRvFQ`, `ppNvU`): which platform the page is
 * about, its status, the versions strip, the kind of post, the dates. Kept out
 * of the components so each rule is tested without rendering them.
 */

export type DetailsStatus = 'published' | 'scheduled' | 'failed' | 'draft' | 'pending_approval' | 'waiting_in_app' | 'unknown'

type Stamp =
  | Date
  | string
  | { toDate: () => Date; seconds?: number }
  | { seconds: number }
  | { _seconds: number }
  | null
  | undefined

/**
 * Coerce whatever shape a timestamp arrives in, or give up honestly.
 *
 * Returns NULL when it cannot read the value. It used to return `new Date()` on
 * both the missing and the unrecognised branch, so the Performance card's
 * "Synced" line and the "Metrics synced" timeline row rendered the moment the
 * details opened: every post looked freshly synced, always.
 *
 * The unrecognised shape was real: a Firestore Admin timestamp that has been
 * through JSON serialisation arrives as `{_seconds, _nanoseconds}`, and
 * `'seconds' in timestamp` is false for it.
 *
 * Never reintroduce a `new Date()` fallback here. "We have no reading" and "we
 * read it this second" are opposite facts.
 */
export const toDate = (timestamp: Stamp | unknown): Date | null => {
  if (!timestamp) return null
  if (timestamp instanceof Date) return Number.isNaN(timestamp.getTime()) ? null : timestamp
  if (typeof timestamp === 'string') {
    const parsed = new Date(timestamp)
    return Number.isNaN(parsed.getTime()) ? null : parsed
  }
  if (typeof timestamp === 'object' && 'toDate' in timestamp && typeof timestamp.toDate === 'function') {
    return timestamp.toDate()
  }
  if (typeof timestamp === 'object' && 'seconds' in timestamp && typeof timestamp.seconds === 'number') {
    return new Date(timestamp.seconds * 1000)
  }
  // The JSON-serialised Admin SDK shape. See the note above.
  if (typeof timestamp === 'object' && '_seconds' in timestamp && typeof timestamp._seconds === 'number') {
    return new Date(timestamp._seconds * 1000)
  }
  return null
}

/**
 * A post read from `GET /api/posts/[postId]` arrives JSON-serialised: its dates
 * are strings. The rest of the app compares them as Dates, so they are revived
 * once here. An unreadable `scheduledFor` stays as it came rather than becoming
 * "now".
 */
export function revivePost(post: ScheduledPost): ScheduledPost {
  const revive = (value: unknown) => toDate(value) ?? undefined
  return {
    ...post,
    scheduledFor: (revive(post.scheduledFor) ?? post.scheduledFor) as Date,
    createdAt: (revive(post.createdAt) ?? post.createdAt) as Date,
    updatedAt: (revive(post.updatedAt) ?? post.updatedAt) as Date,
    publishedAt: revive(post.publishedAt),
    metricsUpdatedAt: revive(post.metricsUpdatedAt),
  }
}

/** The page's status words: `getPostOverallStatus`, with `success` read as published. */
export function detailsStatus(post: ScheduledPost): DetailsStatus {
  const overall = getPostOverallStatus(post)
  return overall === 'success' ? 'published' : overall
}

export interface PlatformView {
  /** The platform the page is about. */
  platform: string
  /** It is the post's bound account's platform (not an archived one from `?platform=`). */
  isBoundPlatform: boolean
  account: SocialAccount | null
}

/**
 * Which platform the page is about.
 *
 * Normally the post's one bound account. The analytics tables link with
 * `?platform=`: posts published before the single-account migration still
 * carry `platformMetrics` for platforms they are no longer bound to, so a
 * LinkedIn row of a post now bound to X must open as LinkedIn, with LinkedIn's
 * numbers, not as the X post. Only the bound platform has an account.
 */
export function resolvePlatform(post: ScheduledPost, accounts: SocialAccount[], override?: string | null): PlatformView {
  const bound = getPostPlatformAccounts(post, accounts)[0]
  const boundPlatform = bound?.platform || post.platform || ''
  const platform = override || boundPlatform
  const isBoundPlatform = !override || override === boundPlatform
  return { platform, isBoundPlatform, account: isBoundPlatform ? bound?.account ?? null : null }
}

/**
 * The metrics stored for the platform on screen. Falls back to the post's
 * only entry ONLY when no platform was asked for: with an explicit one,
 * showing another platform's numbers under its name was the bug.
 */
export function metricsFor(post: ScheduledPost, platform: string, override?: string | null) {
  const metrics = post.platformMetrics as Record<string, NonNullable<ScheduledPost['platformMetrics']>['x']> | undefined
  if (override) return metrics?.[override]
  return (platform ? metrics?.[platform] : undefined) || Object.values(metrics || {})[0]
}

/**
 * The platform's refusal stored on the post, when it failed there. Null on a
 * draft, a post held for approval and one scheduled for later: a refusal still
 * stored on those is from an earlier send, and Retry would be refused.
 */
export function platformError(post: ScheduledPost, platform: string): PlatformError | null {
  if (post.status === 'draft' || post.status === 'pending_approval') return null
  if (post.status === 'scheduled' && post.scheduledFor > new Date()) return null
  const entry = post.platformStatus?.[platform as keyof NonNullable<ScheduledPost['platformStatus']>]
  return typeof entry === 'object' && entry !== null && 'status' in entry && entry.status === 'failed'
    ? (entry as PlatformError)
    : null
}

/** The header's title: the post's first non-empty line, the hook the user wrote. */
export function postTitle(text: string | undefined | null): string | null {
  return (text || '').split('\n').map((l) => l.trim()).find(Boolean) || null
}

export type PostKind = 'carousel' | 'video' | 'image' | 'document' | 'text'

/** What the post is, from its media: "Instagram carousel", "X post". */
export function postKind(mediaUrls: string[] | undefined): PostKind {
  const urls = mediaUrls ?? []
  if (urls.length === 0) return 'text'
  if (urls.length > 1) return 'carousel'
  if (isVideoUrl(urls[0])) return 'video'
  if (isPdfUrl(urls[0])) return 'document'
  return 'image'
}

/** "2 images", "1 video", "3 files": the media line under the post. */
export function mediaSummary(mediaUrls: string[] | undefined): { kind: 'images' | 'videos' | 'files'; count: number } | null {
  const urls = mediaUrls ?? []
  if (urls.length === 0) return null
  const videos = urls.filter(isVideoUrl).length
  if (videos === urls.length) return { kind: 'videos', count: videos }
  if (videos === 0 && !urls.some(isPdfUrl)) return { kind: 'images', count: urls.length }
  return { kind: 'files', count: urls.length }
}

/** The file extension of a media URL, upper-cased ("JPG"), unwrapping Firebase object paths. */
export function mediaExtension(url: string | undefined): string | null {
  if (!url) return null
  let path = url.split('?')[0]
  try {
    path = decodeURIComponent(path)
  } catch {
    // error-reporting: log-only — a malformed escape only loses the label
  }
  const match = /\.([a-z0-9]{2,5})$/i.exec(path)
  if (!match) return null
  const ext = match[1].toUpperCase()
  return ext === 'JPEG' ? 'JPG' : ext
}

/**
 * The versions strip: the post and the other accounts' versions of it, which
 * share its `campaignId` (users never see that word). Ordered as they go out,
 * then by platform, so the strip does not reshuffle when one is opened.
 */
export function versionsOf(post: ScheduledPost, posts: ScheduledPost[]): ScheduledPost[] {
  if (!post.campaignId) return [post]
  const group = posts.filter((p) => p.campaignId === post.campaignId && p.workspaceId === post.workspaceId)
  if (!group.some((p) => p.id === post.id)) group.push(post)
  const time = (p: ScheduledPost) => toDate(p.publishedAt)?.getTime() ?? toDate(p.scheduledFor)?.getTime() ?? Infinity
  return group.sort((a, b) => time(a) - time(b) || String(a.platform).localeCompare(String(b.platform)) || a.id.localeCompare(b.id))
}

/** "IN 2H 14M": the time left before a post goes out; null once it has passed. */
export function countdown(at: Date, now: Date): { days: number; hours: number; minutes: number } | null {
  const ms = at.getTime() - now.getTime()
  if (ms <= 0) return null
  const minutes = Math.ceil(ms / 60_000)
  return { days: Math.floor(minutes / 1440), hours: Math.floor((minutes % 1440) / 60), minutes: minutes % 60 }
}

/** Which day of its life a post is on: 0 is the publish day. */
export function ageInDays(publishedAt: Date | null, now: Date): number | null {
  if (!publishedAt) return null
  return Math.max(0, Math.floor((now.getTime() - publishedAt.getTime()) / 86_400_000))
}

/** 'today' / 'tomorrow' / 'yesterday' / null, in the reader's own zone. */
export function relativeDay(at: Date, now: Date): 'today' | 'tomorrow' | 'yesterday' | null {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const diff = Math.round((day(at) - day(now)) / 86_400_000)
  return diff === 0 ? 'today' : diff === 1 ? 'tomorrow' : diff === -1 ? 'yesterday' : null
}

/** The account cannot publish until it is reconnected. */
export function needsReconnect(account: SocialAccount | null): boolean {
  if (!account) return true
  return account.isActive === false || account.tokenHealthStatus === 'needs_reconnection' || account.tokenHealthStatus === 'expired'
}

/**
 * "X, Threads and Bluesky" in the reader's language. `Intl.ListFormat` is in
 * every supported browser but not in this repo's TS lib target.
 */
export function formatList(locale: string, items: string[]): string {
  try {
    const ListFormat = (Intl as unknown as { ListFormat: new (l: string, o: object) => { format: (x: string[]) => string } }).ListFormat
    return new ListFormat(locale, { style: 'long', type: 'conjunction' }).format(items)
  } catch {
    // error-reporting: log-only — an old engine without ListFormat; a comma list reads fine.
    return items.join(', ')
  }
}
