/**
 * Where a post's details page and the composer were opened from, carried as
 * `?from=` so a reload, the browser's Back and a copied link keep it. The
 * breadcrumb's first item, the phone's back link and the way out after a
 * delete all go back there.
 *
 * Values:
 * - `calendar:<month|week|list>:<YYYY-MM-DD>`: the Calendar, on that view and day
 * - `home`
 * - `analytics` or `analytics:<accountId>`: the Analytics page, on that account
 * - `posts`, or no `?from=`: the Posts list (a link opened directly lands here)
 *
 * Only these shapes are read, and each becomes a fixed path inside the
 * workspace, so `?from=` cannot send anyone off the app. Pure, so it is tested
 * without React.
 */

export const POST_ORIGIN_PARAM = 'from'

export type CalendarOriginView = 'month' | 'week' | 'list'

export type PostOrigin =
  | { page: 'posts' }
  | { page: 'home' }
  | { page: 'calendar'; view: CalendarOriginView; day: string }
  | { page: 'analytics'; accountId: string | null }

export const POSTS_ORIGIN: PostOrigin = { page: 'posts' }

const CALENDAR_VIEWS: readonly CalendarOriginView[] = ['month', 'week', 'list']
const DAY = /^\d{4}-\d{2}-\d{2}$/
const ACCOUNT_ID = /^[A-Za-z0-9_-]{1,128}$/

/** The origin a `?from=` value names; anything unreadable is the Posts list. */
export function parsePostOrigin(raw: string | null | undefined): PostOrigin {
  if (!raw) return POSTS_ORIGIN
  const [page, ...rest] = raw.split(':')
  switch (page) {
    case 'home':
      return rest.length === 0 ? { page: 'home' } : POSTS_ORIGIN
    case 'analytics': {
      if (rest.length === 0) return { page: 'analytics', accountId: null }
      const accountId = rest.join(':')
      return ACCOUNT_ID.test(accountId) ? { page: 'analytics', accountId } : { page: 'analytics', accountId: null }
    }
    case 'calendar': {
      const [view, day] = rest
      if (rest.length !== 2 || !CALENDAR_VIEWS.includes(view as CalendarOriginView) || !DAY.test(day)) {
        return POSTS_ORIGIN
      }
      return { page: 'calendar', view: view as CalendarOriginView, day }
    }
    default:
      return POSTS_ORIGIN
  }
}

/** The origin in a query string (`?from=…`); none is the Posts list. */
export function postOriginFromSearch(search: string): PostOrigin {
  return parsePostOrigin(new URLSearchParams(search).get(POST_ORIGIN_PARAM))
}

/** The `?from=` value for an origin, or null for the Posts list, which needs none. */
export function formatPostOrigin(origin: PostOrigin): string | null {
  switch (origin.page) {
    case 'posts':
      return null
    case 'home':
      return 'home'
    case 'analytics':
      return origin.accountId ? `analytics:${origin.accountId}` : 'analytics'
    case 'calendar':
      return `calendar:${origin.view}:${origin.day}`
  }
}

/** `href` with the origin added as `?from=` (or `&from=`); unchanged for the Posts list. */
export function withPostOrigin(href: string, origin: PostOrigin): string {
  const value = formatPostOrigin(origin)
  if (!value) return href
  const [path, hash] = href.split('#', 2)
  const sep = path.includes('?') ? '&' : '?'
  return `${path}${sep}${POST_ORIGIN_PARAM}=${encodeURIComponent(value)}${hash !== undefined ? `#${hash}` : ''}`
}

/**
 * The page an origin returns to. `postsHref` is the Posts list's URL with the
 * view it was left in (`usePostsListHref`).
 */
export function postOriginHref(origin: PostOrigin, workspaceId: string, postsHref: string): string {
  const base = `/workspace/${workspaceId}`
  switch (origin.page) {
    case 'posts':
      return postsHref
    case 'home':
      return `${base}/home`
    case 'analytics':
      return origin.accountId ? `${base}/analytics?account=${encodeURIComponent(origin.accountId)}` : `${base}/analytics`
    case 'calendar':
      return `${base}/calendar?date=${origin.day}&view=${origin.view}`
  }
}

/** The message key, under the breadcrumb's namespace, naming the page an origin returns to. */
export type PostOriginLabelKey = 'breadcrumbPosts' | 'breadcrumbHome' | 'breadcrumbAnalytics' | 'breadcrumbCalendar'

export function postOriginLabelKey(origin: PostOrigin): PostOriginLabelKey {
  switch (origin.page) {
    case 'posts':
      return 'breadcrumbPosts'
    case 'home':
      return 'breadcrumbHome'
    case 'analytics':
      return 'breadcrumbAnalytics'
    case 'calendar':
      return 'breadcrumbCalendar'
  }
}
