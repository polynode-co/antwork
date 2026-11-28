import type { PostStatus } from '@/components/calendar/calendar-v3'

/**
 * The calendar's status colours and its status filter (2026-11-19).
 *
 * One colour per state, from the surface tokens in `src/lib/colors.ts`, the
 * same family the Posts table's StatusChip uses: scheduled `info` (blue),
 * draft `ink-muted` grey on `band` with a dashed outline, published `ok`
 * (green), failed `danger` (red), and `flame` for the one state that asks for
 * someone, to approve. An entry carries a light tint of its colour and a
 * strong left edge, so the text stays ink on near-white.
 *
 * The filter is a view preference only: what the legend toggles off is not
 * drawn, nothing is fetched or written differently, and the MCP calendar
 * (`list_posts(group_by_day=)`) never sees it.
 */

export interface StatusTone {
  /** The entry's background: a light tint of the status colour. */
  tint: string
  /** The entry's strong left edge. */
  edge: string
  /** A solid bar in the status colour (the hover card's top edge). */
  bar: string
  /** The mobile dot and the legend swatch. */
  dot: string
  /** The time on an entry and the status words on the hover card. */
  text: string
}

export const STATUS_TONE: Record<PostStatus, StatusTone> = {
  scheduled: { tint: 'bg-info/[0.07]', edge: 'border-l-info', bar: 'bg-info', dot: 'bg-info', text: 'text-info' },
  draft: {
    tint: 'bg-band',
    edge: 'border-l-ink-muted',
    bar: 'bg-ink-muted',
    dot: 'bg-white border-[1.5px] border-dashed border-ink-muted',
    text: 'text-ink-muted',
  },
  // Green text at this size is thin on white; the edge, dot and check carry
  // the colour, the time stays soft ink.
  published: { tint: 'bg-ok/[0.07]', edge: 'border-l-ok', bar: 'bg-ok', dot: 'bg-ok', text: 'text-ink-soft' },
  failed: { tint: 'bg-danger/[0.06]', edge: 'border-l-danger', bar: 'bg-danger', dot: 'bg-danger', text: 'text-danger' },
  pending_approval: {
    tint: 'bg-flame-tint',
    edge: 'border-l-flame',
    bar: 'bg-flame',
    dot: 'bg-white border-[1.5px] border-flame',
    text: 'text-flame',
  },
  // A TikTok video in the creator's TikTok app, for them to post there: the
  // flame tint of a state that asks for someone, never the green of
  // published, with an ink edge so it reads apart from "To approve".
  waiting_in_app: {
    tint: 'bg-flame-tint',
    edge: 'border-l-ink',
    bar: 'bg-flame',
    dot: 'bg-flame',
    text: 'text-flame',
  },
  // A status the app cannot place: quiet, never passed off as scheduled.
  unknown: { tint: 'bg-band', edge: 'border-l-ink-faint', bar: 'bg-ink-faint', dot: 'bg-ink-faint', text: 'text-ink-muted' },
}

/**
 * The statuses the legend toggles, in its order. `unknown` is always drawn,
 * and so is `waiting_in_app` (rare, and it asks for the person).
 */
export type FilterableStatus = Exclude<PostStatus, 'unknown' | 'waiting_in_app'>

export function legendStatuses(showApproval: boolean): FilterableStatus[] {
  return ['scheduled', 'draft', 'published', 'failed', ...(showApproval ? (['pending_approval'] as const) : [])]
}

/** Drafts are off until the reader turns them on; everything else is on. */
export const DEFAULT_HIDDEN_STATUSES: readonly FilterableStatus[] = ['draft']

const FILTERABLE: readonly FilterableStatus[] = ['scheduled', 'draft', 'published', 'failed', 'pending_approval']

/** The localStorage key, per signed-in user so a shared browser keeps each one's choice. */
export function statusFilterKey(uid?: string | null): string {
  return uid ? `antwork:calendar:statuses:${uid}` : 'antwork:calendar:statuses'
}

/** The browser's localStorage, or null where reading it throws (blocked storage, SSR). */
export function browserStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    // error-reporting: log-only — no storage means the defaults, every visit
    return null
  }
}

/** The raw stored filter for a key, or null when there is none or no storage. */
export function storedFilterRaw(key: string): string | null {
  try {
    return browserStorage()?.getItem(key) ?? null
  } catch {
    // error-reporting: log-only — unreadable storage reads as nothing stored
    return null
  }
}

/**
 * The hidden statuses a reader saved, or the defaults when nothing usable is
 * stored. Hidden ones are stored rather than shown ones, so a status added
 * later starts visible.
 */
export function readHiddenStatuses(storage: Pick<Storage, 'getItem'> | null | undefined, key: string): FilterableStatus[] {
  try {
    const raw = storage?.getItem(key)
    if (!raw) return [...DEFAULT_HIDDEN_STATUSES]
    const parsed: unknown = JSON.parse(raw)
    const hidden = (parsed as { hidden?: unknown })?.hidden
    if (!Array.isArray(hidden)) return [...DEFAULT_HIDDEN_STATUSES]
    return FILTERABLE.filter((s) => hidden.includes(s))
  } catch {
    // error-reporting: log-only — unreadable storage falls back to the defaults
    return [...DEFAULT_HIDDEN_STATUSES]
  }
}

export function writeHiddenStatuses(
  storage: Pick<Storage, 'setItem'> | null | undefined,
  key: string,
  hidden: readonly FilterableStatus[],
): void {
  try {
    storage?.setItem(key, JSON.stringify({ hidden }))
  } catch {
    // error-reporting: log-only — a full or blocked storage only loses the preference
  }
}

/** The hidden list after one legend click. */
export function toggleStatus(hidden: readonly FilterableStatus[], status: FilterableStatus): FilterableStatus[] {
  return hidden.includes(status) ? hidden.filter((s) => s !== status) : [...hidden, status]
}

export function isStatusShown(status: PostStatus, hidden: readonly FilterableStatus[]): boolean {
  return status === 'unknown' || status === 'waiting_in_app' || !hidden.includes(status)
}

/**
 * The posts the grid draws. Filtered post by post, before versions fold, so
 * hiding drafts drops a draft version and keeps its scheduled siblings.
 */
export function visiblePosts<T>(posts: T[], statusOf: (post: T) => PostStatus, hidden: readonly FilterableStatus[]): T[] {
  return posts.filter((post) => isStatusShown(statusOf(post), hidden))
}

/** How many posts of each status a period holds, shown or not. */
export function countByStatus<T>(posts: T[], statusOf: (post: T) => PostStatus): Partial<Record<PostStatus, number>> {
  const counts: Partial<Record<PostStatus, number>> = {}
  for (const post of posts) {
    const status = statusOf(post)
    counts[status] = (counts[status] ?? 0) + 1
  }
  return counts
}
