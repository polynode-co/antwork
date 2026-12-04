import { useSyncExternalStore } from 'react'
import type { PostSort, PostSortKey } from './post-sort'

/**
 * The Posts list's view (tab, account filter, search, column sort) as a query
 * string, so the browser's Back, a reload and the post page's breadcrumb all
 * land on the view that was left. Pure apart from the sessionStorage helpers
 * and the one hook, so it is tested without React.
 *
 * `?status=` and `?accountId=` are the names older links already use (an
 * account page's "View all", the failed-post emails, the approvals notice), so
 * the page writes the same names it reads.
 */

export type PostsTab = 'ideas' | 'all' | 'needs_you' | 'draft' | 'scheduled' | 'published'

export const ALL_ACCOUNTS = 'all'

export type PostsView = {
  tab: PostsTab
  accountId: string
  query: string
  sort: PostSort | null
}

export const DEFAULT_POSTS_VIEW: PostsView = { tab: 'all', accountId: ALL_ACCOUNTS, query: '', sort: null }

const SORT_KEYS: readonly PostSortKey[] = ['post', 'account', 'status', 'when', 'views', 'likes', 'comments', 'shares']

/**
 * `?status=` to a tab. Failed and held posts live in Needs you, so the older
 * `failed` and `pending_approval` links open it.
 */
export function tabFromStatus(status: string | null): PostsTab | null {
  switch (status) {
    case 'failed':
    case 'pending_approval':
    case 'needs_you':
      return 'needs_you'
    case 'idea':
    case 'ideas':
      return 'ideas'
    case 'all':
    case 'draft':
    case 'scheduled':
    case 'published':
      return status
    default:
      return null
  }
}

/** `when:desc` to a sort; anything else is no sort. */
function parseSort(raw: string | null): PostSort | null {
  if (!raw) return null
  const [key, dir] = raw.split(':')
  if (!SORT_KEYS.includes(key as PostSortKey)) return null
  if (dir !== 'asc' && dir !== 'desc') return null
  return { key: key as PostSortKey, dir }
}

/** The view a query string asks for; what it leaves out is the default. */
export function parsePostsView(search: string): PostsView {
  const params = new URLSearchParams(search)
  return {
    tab: tabFromStatus(params.get('status')) ?? DEFAULT_POSTS_VIEW.tab,
    accountId: params.get('accountId') || DEFAULT_POSTS_VIEW.accountId,
    query: params.get('q') ?? DEFAULT_POSTS_VIEW.query,
    sort: parseSort(params.get('sort')),
  }
}

const VIEW_PARAMS = ['status', 'accountId', 'q', 'sort'] as const

/**
 * The query string for a view, `?` included, or '' for the default view.
 * Defaults are left out so the plain Posts URL stays the plain view. Any
 * other parameter already in `current` is kept as it was.
 */
export function postsViewSearch(view: PostsView, current = ''): string {
  const params = new URLSearchParams(current)
  for (const name of VIEW_PARAMS) params.delete(name)
  if (view.tab !== DEFAULT_POSTS_VIEW.tab) params.set('status', view.tab)
  if (view.accountId && view.accountId !== ALL_ACCOUNTS) params.set('accountId', view.accountId)
  if (view.query) params.set('q', view.query)
  if (view.sort) params.set('sort', `${view.sort.key}:${view.sort.dir}`)
  const out = params.toString()
  return out ? `?${out}` : ''
}

const storageKey = (workspaceId: string) => `antwork:posts-view:${workspaceId}`

/** Remembers the list's view, as its query string, for the post page's way back. */
export function rememberPostsView(workspaceId: string, search: string): void {
  try {
    if (search) sessionStorage.setItem(storageKey(workspaceId), search)
    else sessionStorage.removeItem(storageKey(workspaceId))
  } catch {
    // error-reporting: log-only — sessionStorage full or unavailable; the way
    // back opens the default view.
  }
}

/** The Posts list's URL with the view last left in this tab for the workspace. */
export function postsListHref(workspaceId: string): string {
  const base = `/workspace/${workspaceId}/posts`
  let search = ''
  try {
    search = sessionStorage.getItem(storageKey(workspaceId)) ?? ''
  } catch {
    // error-reporting: log-only — sessionStorage unavailable; the way back
    // opens the default view.
  }
  // Only a query string is ever stored; anything else is not trusted as one.
  return search.startsWith('?') ? `${base}${postsViewSearch(parsePostsView(search))}` : base
}

const noSubscription = () => () => {}

/**
 * `postsListHref` for a link: the plain list on the server and while
 * hydrating, so the markup matches, then the remembered view.
 */
export function usePostsListHref(workspaceId: string): string {
  return useSyncExternalStore(
    noSubscription,
    () => postsListHref(workspaceId),
    () => `/workspace/${workspaceId}/posts`
  )
}
