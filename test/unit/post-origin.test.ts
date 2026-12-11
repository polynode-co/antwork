/**
 * A post's breadcrumb and Back follow the page it was opened from (`?from=`):
 * the Calendar on its view and day, Home, Analytics on its account, or Posts
 * when the post was opened directly.
 */
import {
  POSTS_ORIGIN,
  formatPostOrigin,
  parsePostOrigin,
  postOriginFromSearch,
  postOriginHref,
  postOriginLabelKey,
  withPostOrigin,
  type PostOrigin,
} from '@/lib/posts/post-origin'

const WS = 'ws1'
const POSTS = '/workspace/ws1/posts?status=scheduled'

describe('parsePostOrigin', () => {
  it('reads the calendar with its view and day', () => {
    expect(parsePostOrigin('calendar:week:2026-12-07')).toEqual({ page: 'calendar', view: 'week', day: '2026-12-07' })
    expect(parsePostOrigin('calendar:month:2026-11-01')).toEqual({ page: 'calendar', view: 'month', day: '2026-11-01' })
    expect(parsePostOrigin('calendar:list:2026-11-01')).toEqual({ page: 'calendar', view: 'list', day: '2026-11-01' })
  })

  it('reads home and analytics, with or without an account', () => {
    expect(parsePostOrigin('home')).toEqual({ page: 'home' })
    expect(parsePostOrigin('analytics')).toEqual({ page: 'analytics', accountId: null })
    expect(parsePostOrigin('analytics:acc_1-x')).toEqual({ page: 'analytics', accountId: 'acc_1-x' })
  })

  it('is the Posts list when opened directly or with anything unreadable', () => {
    for (const raw of [null, undefined, '', 'posts', 'nowhere', 'calendar', 'calendar:year:2026-12-07', 'calendar:week:7 Dec', 'calendar:week:2026-12-07:x', 'home:x', 'https://evil.example']) {
      expect(parsePostOrigin(raw)).toEqual(POSTS_ORIGIN)
    }
  })

  it('drops an account id that is not one', () => {
    expect(parsePostOrigin('analytics:../../x')).toEqual({ page: 'analytics', accountId: null })
  })

  it('reads it from a query string', () => {
    expect(postOriginFromSearch('?postId=p&from=calendar%3Aweek%3A2026-12-07')).toEqual({ page: 'calendar', view: 'week', day: '2026-12-07' })
    expect(postOriginFromSearch('?postId=p')).toEqual(POSTS_ORIGIN)
  })
})

describe('formatPostOrigin and withPostOrigin', () => {
  const origins: PostOrigin[] = [
    { page: 'calendar', view: 'month', day: '2026-12-01' },
    { page: 'home' },
    { page: 'analytics', accountId: null },
    { page: 'analytics', accountId: 'acc1' },
  ]

  it('round-trips every origin through a URL', () => {
    for (const origin of origins) {
      const href = withPostOrigin('/workspace/ws1/posts/p1', origin)
      expect(postOriginFromSearch(href.slice(href.indexOf('?')))).toEqual(origin)
    }
  })

  it('adds nothing for the Posts list', () => {
    expect(formatPostOrigin(POSTS_ORIGIN)).toBeNull()
    expect(withPostOrigin('/workspace/ws1/posts/p1', POSTS_ORIGIN)).toBe('/workspace/ws1/posts/p1')
  })

  it('joins an existing query string with &', () => {
    expect(withPostOrigin('/workspace/ws1/compose?postId=p1&focus=schedule', { page: 'home' })).toBe(
      '/workspace/ws1/compose?postId=p1&focus=schedule&from=home'
    )
  })
})

describe('the breadcrumb a post shows', () => {
  const crumb = (raw: string | null) => {
    const origin = parsePostOrigin(raw)
    return { label: postOriginLabelKey(origin), href: postOriginHref(origin, WS, POSTS) }
  }

  it('from the Calendar: back to the same view and day', () => {
    expect(crumb('calendar:week:2026-12-07')).toEqual({
      label: 'breadcrumbCalendar',
      href: '/workspace/ws1/calendar?date=2026-12-07&view=week',
    })
    expect(crumb('calendar:month:2026-11-15')).toEqual({
      label: 'breadcrumbCalendar',
      href: '/workspace/ws1/calendar?date=2026-11-15&view=month',
    })
  })

  it('from Posts: back to the list in the view it was left in', () => {
    expect(crumb('posts')).toEqual({ label: 'breadcrumbPosts', href: POSTS })
  })

  it('from Analytics: back to Analytics on the account it showed', () => {
    expect(crumb('analytics')).toEqual({ label: 'breadcrumbAnalytics', href: '/workspace/ws1/analytics' })
    expect(crumb('analytics:acc1')).toEqual({ label: 'breadcrumbAnalytics', href: '/workspace/ws1/analytics?account=acc1' })
  })

  it('from Home: back to Home', () => {
    expect(crumb('home')).toEqual({ label: 'breadcrumbHome', href: '/workspace/ws1/home' })
  })

  it('opened directly: Posts', () => {
    expect(crumb(null)).toEqual({ label: 'breadcrumbPosts', href: POSTS })
  })
})
