import { DEFAULT_YOUTUBE_CATEGORY_ID } from '@/lib/platforms/youtube/categories'
import { youtubeTagsProblem } from '@/lib/platforms/youtube/tags'
import { DESCRIPTION_MAX, descriptionBytes, titleProblem } from '@/lib/youtube-uploads/answers'
import type { ReviewChannel, ReviewList, ReviewVideo, UploadLists } from '@/lib/youtube-uploads/list'
import type { UploadAnswers } from '@/lib/youtube-uploads/types'
import type { UploadView } from '@/lib/youtube-uploads/view'

/** The review form's rules, apart from its markup: what a video starts with, and what still stops its approval. */

export type PageData = ReviewList & UploadLists & {
  channels: ReviewChannel[]
  /** The owner's reminder and summary emails. Absent for anyone else. */
  reminders?: { on: boolean }
}

export interface Draft {
  accountId: string | null
  title: string
  description: string
  privacyStatus: UploadAnswers['privacyStatus']
  /** Null until answered. */
  madeForKids: boolean | null
  /** Null until answered: a new video never starts with an answer. */
  synthetic: boolean | null
  when: 'time' | 'now'
  at: string | null
  categoryId: string
  playlist: string
  tags: string[]
  thumbnailUrl: string | null
  /** An edit keeps the cover already approved, unless it is changed. */
  keepCover: boolean
}

export type Blocker =
  | 'no_channel'
  | 'not_allowed'
  | 'needs_reviewer'
  | 'title_missing'
  | 'title_long'
  | 'description_long'
  | 'kids'
  | 'synthetic'
  | 'time_missing'
  | 'time_passed'
  | 'tags'

const PRIVACY = ['public', 'unlisted', 'private']
const privacyOf = (value: unknown): Draft['privacyStatus'] =>
  typeof value === 'string' && PRIVACY.includes(value) ? (value as Draft['privacyStatus']) : 'public'

export const hasPassed = (iso: string | null, now = Date.now()) => Boolean(iso) && Date.parse(iso as string) <= now

/** The channel for the next video: the composer's, the one chosen on the page, the last used, or the first. */
export function pickChannel(channels: ReviewChannel[], ...wanted: (string | null | undefined)[]): ReviewChannel | null {
  const connected = channels.filter((c) => c.connected)
  for (const id of wanted) {
    const match = connected.find((c) => c.id === id)
    if (match) return match
  }
  return connected.find((c) => c.mayApprove) ?? connected[0] ?? null
}

export function draftOf(video: ReviewVideo, channel: ReviewChannel | null, now = Date.now()): Draft {
  const { settings } = video
  const defaults = channel?.defaults ?? {}
  const passed = video.now || hasPassed(video.suggestedAt, now)
  return {
    accountId: channel?.id ?? null,
    title: video.title,
    description: video.description,
    privacyStatus: privacyOf(settings.privacyStatus ?? defaults.privacyStatus),
    madeForKids: settings.madeForKids ?? defaults.madeForKids ?? null,
    synthetic: null,
    // Without a time the owner chooses one, or says now: an empty field is never "now".
    when: passed ? 'now' : 'time',
    at: passed ? null : video.suggestedAt,
    categoryId: settings.categoryId ?? defaults.categoryId ?? DEFAULT_YOUTUBE_CATEGORY_ID,
    playlist: settings.playlist ?? '',
    tags: settings.tags ?? [],
    thumbnailUrl: settings.thumbnailUrl ?? null,
    keepCover: false,
  }
}

/** An approved video, to change it. It keeps the answers its owner gave for it. */
export function draftOfUpload(upload: UploadView, now = Date.now()): Draft {
  const passed = hasPassed(upload.scheduledFor, now)
  return {
    accountId: upload.accountId,
    title: upload.title,
    description: upload.description,
    privacyStatus: privacyOf(upload.privacyStatus),
    madeForKids: upload.madeForKids,
    synthetic: upload.containsSyntheticMedia,
    when: 'time',
    at: passed ? null : upload.scheduledFor,
    categoryId: upload.categoryId ?? DEFAULT_YOUTUBE_CATEGORY_ID,
    playlist: upload.playlist ?? '',
    tags: upload.tags,
    thumbnailUrl: null,
    keepCover: upload.hasCover,
  }
}

/** The first thing that stops the approval, in the order of the form. */
export function blockerOf(draft: Draft, channel: ReviewChannel | null, now = Date.now()): Blocker | null {
  if (!channel?.connected) return 'no_channel'
  if (!channel.mayApprove) return channel.needsReviewer ? 'needs_reviewer' : 'not_allowed'
  const title = titleProblem(draft.title)
  if (title) return title === 'missing' ? 'title_missing' : 'title_long'
  if (descriptionBytes(draft.description.trim()) > DESCRIPTION_MAX) return 'description_long'
  if (draft.madeForKids === null) return 'kids'
  if (draft.synthetic === null) return 'synthetic'
  if (draft.when === 'time') {
    if (!draft.at) return 'time_missing'
    if (hasPassed(draft.at, now)) return 'time_passed'
  }
  return youtubeTagsProblem(draft.tags) ? 'tags' : null
}

export function answersOf(draft: Draft): Record<string, unknown> {
  return {
    accountId: draft.accountId,
    title: draft.title,
    description: draft.description,
    privacyStatus: draft.privacyStatus,
    madeForKids: draft.madeForKids,
    containsSyntheticMedia: draft.synthetic,
    at: draft.when === 'now' ? null : draft.at,
    categoryId: draft.categoryId,
    playlist: draft.playlist,
    tags: draft.tags,
    thumbnailUrl: draft.thumbnailUrl,
  }
}

/** Whether an edit changes only the time, which keeps the approval. */
export function onlyTimeChanged(before: Draft, after: Draft): boolean {
  const rest = (draft: Draft) => JSON.stringify({ ...draft, when: null, at: null })
  return rest(before) === rest(after)
}

/**
 * The text changed in the library while it was on screen. What the reviewer
 * wrote stays; what they had not touched becomes the new text.
 */
export function mergeNewText(draft: Draft, before: ReviewVideo, after: ReviewVideo, now = Date.now()): Draft {
  const suggestionShown = draft.at === before.suggestedAt || (draft.at === null && hasPassed(before.suggestedAt, now))
  const passed = hasPassed(after.suggestedAt, now)
  return {
    ...draft,
    title: draft.title === before.title ? after.title : draft.title,
    description: draft.description === before.description ? after.description : draft.description,
    ...(suggestionShown && before.suggestedAt !== after.suggestedAt
      ? { at: passed ? null : after.suggestedAt, when: passed ? ('now' as const) : ('time' as const) }
      : {}),
  }
}

/** The row to open once `fileId` left the list: the one that takes its place, or the last. */
export function nextAfter(videos: ReviewVideo[], fileId: string): string | null {
  const at = videos.findIndex((v) => v.fileId === fileId)
  const rest = videos.filter((v) => v.fileId !== fileId)
  return rest[Math.min(Math.max(at, 0), rest.length - 1)]?.fileId ?? null
}

/** Percent sent and minutes left, from the bytes and how long they took. */
export function progressOf(progress: UploadView['progress'], now = Date.now()): { percent: number; minutes: number | null } | null {
  if (!progress?.total) return null
  const share = Math.min(1, progress.sent / progress.total)
  const elapsed = now - Date.parse(progress.startedAt)
  const left = share > 0.02 && elapsed > 0 ? (elapsed / share) * (1 - share) : null
  return { percent: Math.round(share * 100), minutes: left === null ? null : Math.max(1, Math.ceil(left / 60_000)) }
}
