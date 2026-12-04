import type { ScheduledPost, SocialAccount } from '@/types/database'
import { getRequiredMediaTypes, isMediaRequired } from '@/lib/platforms/common/media-specs'
import { tokenCanPublish } from '@/lib/socials/account-attention'
import { firstCommentSkippedPosts, xTooLongPosts } from '@/lib/support/broken-accounts'
import { draftProposal, type DraftProposal } from '@/lib/posts/draft-proposal'
import { waitingUntil } from '@/lib/posts/our-side-failure'
import { daysUntil } from './post-groups'
import { getPostOverallStatus } from './table-utils'

/**
 * The Posts list (v3, Pencil `jqMAq`): one flat row per account post, in date
 * sections, with the versions of one post kept next to each other.
 *
 * Posts that share a `campaignId` are one post with a version per network.
 * Versions that go out within an hour of each other are joined: the first
 * leads and the others follow it, as equal rows joined by the table's darker
 * left edge (`groupPlaces`), and the run sorts at its lead's time. Versions
 * further apart (Thursday 12:00 and Friday 19:00) are separate rows, each at
 * its own time, so the list stays in time order (#3359). Users never see the
 * word "campaign".
 *
 * Pure and deterministic: everything is decided from the posts and one `now`.
 */

/** `sorted`: every post in one list, ordered by a column the reader picked. */
export type SectionKey = 'today' | 'thisWeek' | 'later' | 'noDate' | 'published' | 'earlier' | 'sorted'

export const SECTION_ORDER: readonly SectionKey[] = ['today', 'thisWeek', 'later', 'noDate', 'published', 'earlier']

/** A published post counts as recent for this many days, today included. */
export const RECENT_PUBLISHED_DAYS = 7

/** Versions of a post this close to the first of them are drawn as one post. */
const JOIN_WINDOW_MS = 60 * 60 * 1000

export interface ListEntry<T> {
  row: T
  /** A following version of the post above it: it moves and pages with its lead. */
  version: boolean
  /** The group it belongs to: the shared campaign, or the post itself. */
  groupKey: string
}

export interface ListSection<T> {
  key: SectionKey
  /** Rows in the whole section, before any "load more" limit. */
  total: number
  /** The rows shown. */
  entries: Array<ListEntry<T>>
  /** Every row in the section, for totals that must not shrink with the limit. */
  all: Array<ListEntry<T>>
}

/**
 * When a post goes out, or went out: `publishedAt` once published (falling
 * back to the time it was scheduled for), `scheduledFor` while it is ahead.
 * A draft has a time only when somebody chose one (`draftProposal`): the
 * proposed date, which files it under its day like any other post but is
 * drawn as a proposal. A draft whose date is the creation stamp has none.
 */
export function goesOutAt(post: ScheduledPost): Date | null {
  const status = getPostOverallStatus(post)
  if (status === 'draft') return draftProposalOf(post) === 'none' ? null : validDate(post.scheduledFor)
  if (status === 'success') return validDate(post.publishedAt) ?? validDate(post.scheduledFor)
  if (status === 'waiting_in_app') return validDate(post.sentToAppAt) ?? validDate(post.scheduledFor)
  return validDate(post.scheduledFor)
}

/**
 * Whether a row's time is only a draft's proposal, still ahead or already
 * passed with nothing sent; null for a post whose time is real or that has none.
 */
export function proposalOf(post: ScheduledPost, now: Date): Exclude<DraftProposal, 'none'> | null {
  if (getPostOverallStatus(post) !== 'draft') return null
  const proposal = draftProposalOf(post, now)
  return proposal === 'none' ? null : proposal
}

function draftProposalOf(post: ScheduledPost, now: Date = new Date()): DraftProposal {
  return draftProposal(
    { status: 'draft', scheduledFor: validDate(post.scheduledFor), createdAt: validDate(post.createdAt) },
    now,
  )
}

/** Which section a post (a group's lead) sits in. */
export function sectionFor(post: ScheduledPost, now: Date): SectionKey {
  const at = goesOutAt(post)
  if (!at) return 'noDate'
  const days = daysUntil(at, now)
  if (getPostOverallStatus(post) === 'success') {
    return days > -RECENT_PUBLISHED_DAYS ? 'published' : 'earlier'
  }
  // A time that has passed without the post going out (failed, held,
  // overdue, or a draft's passed proposal) is not "today" unless it is today.
  if (days < 0) return 'earlier'
  if (days === 0) return 'today'
  // The rest of this calendar week, Monday to Sunday.
  const daysToSunday = (7 - now.getDay()) % 7
  return days <= daysToSunday ? 'thisWeek' : 'later'
}

/**
 * Group rows by post, order each group lead-first, file every group under its
 * lead's section, and order the sections and the groups inside them.
 */
export function buildSections<T extends { post: ScheduledPost }>(rows: T[], now: Date): Array<ListSection<T>> {
  const groups = new Map<string, T[]>()
  for (const row of rows) {
    const key = row.post.campaignId ? `campaign:${row.post.campaignId}` : `post:${row.post.id}`
    const members = groups.get(key)
    if (members) members.push(row)
    else groups.set(key, [row])
  }

  const bySection = new Map<SectionKey, Array<{ key: string; members: T[]; lead: ScheduledPost }>>()
  for (const [key, members] of groups) {
    const ordered = [...members].sort((a, b) => leadOrder(a.post, b.post))
    splitByTime(ordered).forEach((run, n) => {
      const lead = run[0].post
      const section = sectionFor(lead, now)
      const list = bySection.get(section) ?? []
      // Each run is its own group, so two runs that land next to each other stay apart.
      list.push({ key: n === 0 ? key : `${key}#${lead.id}`, members: run, lead })
      bySection.set(section, list)
    })
  }

  const sections: Array<ListSection<T>> = []
  for (const section of SECTION_ORDER) {
    const list = bySection.get(section)
    if (!list?.length) continue
    list.sort((a, b) => groupOrder(section, a.lead, b.lead))
    const entries = list.flatMap(({ key, members }) =>
      members.map((row, i) => ({ row, version: i > 0, groupKey: key })),
    )
    sections.push({ key: section, total: entries.length, entries, all: entries })
  }
  return sections
}

/**
 * The first `limit` rows, never cutting a group in half: a group that starts
 * inside the limit is shown whole. Section totals keep counting every row.
 */
export function limitSections<T>(sections: Array<ListSection<T>>, limit: number): {
  sections: Array<ListSection<T>>
  shown: number
  total: number
} {
  const total = sections.reduce((n, s) => n + s.entries.length, 0)
  const out: Array<ListSection<T>> = []
  let shown = 0
  for (const section of sections) {
    if (shown >= limit) break
    const entries: Array<ListEntry<T>> = []
    for (const entry of section.entries) {
      if (shown >= limit && !entry.version) break
      entries.push(entry)
      shown += 1
    }
    if (entries.length) out.push({ ...section, entries })
  }
  return { sections: out, shown, total }
}

/**
 * Where a row sits in its post's run of rows (Pencil `y25U0u`, variant G).
 * `first`, `middle` and `last` carry the darker left edge and have no divider
 * between them; `single` carries nothing.
 */
export type GroupEdge = 'single' | 'first' | 'middle' | 'last'

export interface GroupPlace {
  edge: GroupEdge
  /** 1-based position in the run, and the run's length: "version 2 of 4". */
  index: number
  size: number
}

/**
 * The place of every row among the rows drawn next to it, one per entry.
 *
 * Only neighbours count: versions of one post are joined while they are
 * adjacent, so a version that a sort or a filter moved away from its siblings
 * is a `single`, like a post on one account.
 */
export function groupPlaces<T>(entries: ReadonlyArray<ListEntry<T>>): GroupPlace[] {
  const places: GroupPlace[] = []
  let start = 0
  while (start < entries.length) {
    let end = start + 1
    while (end < entries.length && entries[end].groupKey === entries[start].groupKey) end += 1
    const size = end - start
    for (let i = 0; i < size; i += 1) {
      const edge: GroupEdge = size === 1 ? 'single' : i === 0 ? 'first' : i === size - 1 ? 'last' : 'middle'
      places.push({ edge, index: i + 1, size })
    }
    start = end
  }
  return places
}

/** What a draft, held or scheduled post still needs before it can go out. */
export function missingMedia(post: ScheduledPost): 'video' | 'media' | null {
  const status = getPostOverallStatus(post)
  if (status !== 'draft' && status !== 'scheduled' && status !== 'pending_approval') return null
  const platform = post.platform ?? ''
  if (!platform || !isMediaRequired(platform)) return null
  if ((post.content?.mediaUrls?.length ?? 0) > 0) return null
  const required = getRequiredMediaTypes(platform)
  return required.includes('video') && !required.includes('image') ? 'video' : 'media'
}

/**
 * A scheduled post that will fail at its time because its account needs
 * reconnecting (#3274), the same rule as `reconnectBlockedPosts`. `account` is
 * the post's own, from every account (`allAccounts`), never the publish targets.
 */
export function needsReconnect(post: ScheduledPost, account: Pick<SocialAccount, 'tokenHealthStatus'> | null | undefined): boolean {
  if (!account || tokenCanPublish(account.tokenHealthStatus)) return false
  return !post.deletedAt && getPostOverallStatus(post) === 'scheduled'
}

type CommentAccount = Pick<SocialAccount, 'id' | 'platform' | 'tokenHealthStatus' | 'firstCommentNeedsReconnect'>

/**
 * A scheduled post that goes out without its first comment, because the
 * account's grant lacks the comment permission (#3402), the same rule as
 * `firstCommentSkippedPosts`. `locked`: the owner is on Free, where no first
 * comment posts and a reconnect changes nothing.
 */
export function firstCommentSkipped(post: ScheduledPost, account: Partial<CommentAccount> | null | undefined, locked = false): boolean {
  if (!account?.id || !account.platform) return false
  return firstCommentSkippedPosts([post], [account as CommentAccount], { locked }).length > 0
}

type XLimitAccount = Pick<SocialAccount, 'id' | 'platform' | 'tokenHealthStatus' | 'xLongPostRefusedAt'>

/**
 * A scheduled X post over 280 on an account X holds to 280 (#3492), the same
 * rule as `xTooLongPosts`: it fails at its time unless trimmed or split.
 */
function xTooLong(post: ScheduledPost, account: Partial<XLimitAccount> | null | undefined): boolean {
  if (!account?.id || account.platform !== 'x') return false
  return xTooLongPosts([post], [account as XLimitAccount]).length > 0
}

/**
 * A failure the user has to act on: stored `failed` and not held to go out on
 * its own (a YouTube upload waiting for the daily reset or a LinkedIn post
 * held after the share limit, `waitingUntil`). The Needs you tab lists these
 * and its red count counts the same ones.
 */
export function failedNeedsYou(post: ScheduledPost): boolean {
  if (getPostOverallStatus(post) !== 'failed') return false
  return waitingUntil(post as { status?: unknown; ourSideFailure?: unknown }) === null
}

/**
 * The "Needs you" tab: a failure, a send held for approval, a status the app
 * cannot place, a post its network will refuse for missing media, one that
 * will fail because its account needs reconnecting or because X holds the
 * account to 280 and it is longer, one whose first comment will be
 * skipped until it is reconnected, or a TikTok video waiting in the
 * creator's TikTok app for them to finish and post it there.
 */
export function needsYou(
  post: ScheduledPost,
  account?: (Pick<SocialAccount, 'tokenHealthStatus'> & Partial<CommentAccount> & Partial<XLimitAccount>) | null,
  opts: { firstCommentLocked?: boolean } = {},
): boolean {
  const status = getPostOverallStatus(post)
  if (status === 'failed') return failedNeedsYou(post)
  if (status === 'pending_approval' || status === 'waiting_in_app' || status === 'unknown') return true
  if (needsReconnect(post, account)) return true
  if (xTooLong(post, account)) return true
  if (firstCommentSkipped(post, account, opts.firstCommentLocked)) return true
  return missingMedia(post) !== null
}

/**
 * The When column: "Today 12:00", "Fri 19:00" within the week ahead,
 * "Tue 10 19:00" within a month either side, then the date with its month
 * (and year when it is not this one). 24-hour, so the mono column lines up.
 */
export function formatWhen(at: Date, now: Date, locale: string, todayLabel: string): string {
  const time = at.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  const days = daysUntil(at, now)
  if (days === 0) return `${todayLabel} ${time}`
  if (days > 0 && days < 7) return `${at.toLocaleDateString(locale, { weekday: 'short' })} ${time}`
  if (Math.abs(days) <= 27) {
    return `${at.toLocaleDateString(locale, { weekday: 'short' })} ${at.getDate()} ${time}`
  }
  const sameYear = at.getFullYear() === now.getFullYear()
  return `${at.toLocaleDateString(locale, { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) })} ${time}`
}

/**
 * A post's versions, lead-ordered, cut into runs that go out together: each
 * run holds the versions within `JOIN_WINDOW_MS` of its first one. A version
 * with no time joins only others with no time.
 */
function splitByTime<T extends { post: ScheduledPost }>(ordered: T[]): T[][] {
  const runs: T[][] = []
  let runStart: number | null = null
  for (const row of ordered) {
    const at = time(goesOutAt(row.post))
    const current = runs[runs.length - 1]
    const joins =
      current !== undefined &&
      (at === null || runStart === null ? at === runStart : Math.abs(at - runStart) <= JOIN_WINDOW_MS)
    if (joins) current.push(row)
    else {
      runs.push([row])
      runStart = at
    }
  }
  return runs
}

/** Inside a group: the version that goes out first leads; a tie keeps creation order. */
function leadOrder(a: ScheduledPost, b: ScheduledPost): number {
  const ta = time(goesOutAt(a))
  const tb = time(goesOutAt(b))
  if (ta !== tb) {
    // A version with no time yet goes after the ones that have one.
    if (ta === null) return 1
    if (tb === null) return -1
    return ta - tb
  }
  return (time(a.createdAt) ?? 0) - (time(b.createdAt) ?? 0)
}

/** Between groups: soonest first ahead of you, most recent first behind you. */
function groupOrder(section: SectionKey, a: ScheduledPost, b: ScheduledPost): number {
  switch (section) {
    case 'today':
    case 'thisWeek':
    case 'later':
      return (time(goesOutAt(a)) ?? 0) - (time(goesOutAt(b)) ?? 0)
    case 'published':
    case 'earlier':
      return (time(goesOutAt(b)) ?? 0) - (time(goesOutAt(a)) ?? 0)
    case 'noDate':
      return (time(b.updatedAt ?? b.createdAt) ?? 0) - (time(a.updatedAt ?? a.createdAt) ?? 0)
    case 'sorted':
      // Never built here: `sortPostSections` makes it, in its own order.
      return 0
  }
}

function validDate(value: Date | undefined | null): Date | null {
  if (!value) return null
  const d = value instanceof Date ? value : new Date(value as unknown as string)
  return Number.isFinite(d.getTime()) ? d : null
}

function time(value: Date | undefined | null): number | null {
  const ms = value?.getTime?.()
  return Number.isFinite(ms) ? (ms as number) : null
}
