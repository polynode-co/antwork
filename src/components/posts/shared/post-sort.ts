import type { ScheduledPost } from '@/types/database'
import { accountLabel } from '@/lib/platforms/display-handle'
import type { PostRow } from '../tables/posts-table'
import { goesOutAt, type ListEntry, type ListSection } from './post-sections'
import { getPlatformDisplayName, getPostOverallStatus } from './table-utils'

/**
 * Sorting the Posts table by a column. Pure, so it is tested without React;
 * `posts-table.tsx` draws the headers and the callers sort before paging.
 */

/** A column the table can be ordered by. */
export type PostSortKey = 'post' | 'account' | 'status' | 'when' | 'views' | 'likes' | 'comments' | 'shares'
export type PostSort = { key: PostSortKey; dir: 'asc' | 'desc' }

const METRIC_KEYS = new Set<PostSortKey>(['views', 'likes', 'comments', 'shares'])

/** First click on a column: biggest numbers and latest times first, text A to Z; then the other way; then off. */
export function nextSort(current: PostSort | null, key: PostSortKey): PostSort | null {
  const first: PostSort['dir'] = METRIC_KEYS.has(key) || key === 'when' ? 'desc' : 'asc'
  if (current?.key !== key) return { key, dir: first }
  return current.dir === first ? { key, dir: first === 'asc' ? 'desc' : 'asc' } : null
}

function sortValue(row: PostRow, key: PostSortKey): string | number | null {
  const post = row.post
  switch (key) {
    case 'post':
      return firstLine(post.content?.text).toLowerCase() || null
    case 'account': {
      const account = row.platformAccounts[0]?.account ?? row.account
      return ((account && accountLabel(account)) || getPlatformDisplayName(row.platform)).toLowerCase()
    }
    case 'status':
      return row.platformStatus ?? null
    case 'when':
      return goesOutAt(post)?.getTime() ?? null
    default:
      return metricsOf(post)?.[key] ?? null
  }
}

/**
 * The date sections folded into one list ordered by `sort`. A post's versions
 * stay together under the one that goes out first and move with it; a row
 * with no value for the column (no metrics yet, no date) goes last either way.
 * Apply before `limitSections`, so "Load more" pages through the sorted list.
 */
export function sortPostSections(sections: Array<ListSection<PostRow>>, sort: PostSort | null): Array<ListSection<PostRow>> {
  if (!sort) return sections
  const groups: Array<Array<ListEntry<PostRow>>> = []
  for (const entry of sections.flatMap((s) => s.all)) {
    const last = groups[groups.length - 1]
    if (entry.version && last && last[0].groupKey === entry.groupKey) last.push(entry)
    else groups.push([entry])
  }
  const sign = sort.dir === 'asc' ? 1 : -1
  groups.sort((a, b) => {
    const va = sortValue(a[0].row, sort.key)
    const vb = sortValue(b[0].row, sort.key)
    if (va === null || vb === null) return va === vb ? 0 : va === null ? 1 : -1
    return (va < vb ? -1 : va > vb ? 1 : 0) * sign
  })
  const entries = groups.flat()
  if (entries.length === 0) return []
  return [{ key: 'sorted', total: entries.length, entries, all: entries }]
}

/** A published post's numbers on its own network; null before it went out. */
export function metricsOf(post: ScheduledPost): Record<'views' | 'likes' | 'comments' | 'shares', number | null> | null {
  if (getPostOverallStatus(post) !== 'success' || !post.platform) return null
  const m = post.platformMetrics?.[post.platform as keyof NonNullable<ScheduledPost['platformMetrics']>]?.metrics
  if (!m) return null
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  return { views: n(m.impressions), likes: n(m.likes), comments: n(m.comments), shares: n(m.shares) }
}

/** The first non-empty line of a post's text. */
export function firstLine(text: string | undefined): string {
  return (text ?? '').split('\n').map((l) => l.trim()).find(Boolean) ?? ''
}
