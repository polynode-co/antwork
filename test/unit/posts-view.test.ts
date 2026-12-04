/**
 * @jest-environment jsdom
 */
import {
  DEFAULT_POSTS_VIEW,
  parsePostsView,
  postsListHref,
  postsViewSearch,
  rememberPostsView,
  tabFromStatus,
} from '@/components/posts/shared/posts-view'

describe('parsePostsView', () => {
  it('is the default view for an empty query string', () => {
    expect(parsePostsView('')).toEqual(DEFAULT_POSTS_VIEW)
  })

  it('reads tab, account, search and sort', () => {
    expect(parsePostsView('?status=draft&accountId=acc1&q=launch%20day&sort=when:asc')).toEqual({
      tab: 'draft',
      accountId: 'acc1',
      query: 'launch day',
      sort: { key: 'when', dir: 'asc' },
    })
  })

  it('keeps the older ?status= links working', () => {
    expect(parsePostsView('?status=failed').tab).toBe('needs_you')
    expect(parsePostsView('?status=pending_approval').tab).toBe('needs_you')
    expect(parsePostsView('?status=idea').tab).toBe('ideas')
    expect(tabFromStatus('nonsense')).toBeNull()
  })

  it('ignores a sort it does not know', () => {
    expect(parsePostsView('?sort=bogus:asc').sort).toBeNull()
    expect(parsePostsView('?sort=when:sideways').sort).toBeNull()
    expect(parsePostsView('?sort=when').sort).toBeNull()
  })
})

describe('postsViewSearch', () => {
  it('is empty for the default view, so the plain URL stays plain', () => {
    expect(postsViewSearch(DEFAULT_POSTS_VIEW)).toBe('')
  })

  it('round-trips through parsePostsView', () => {
    const view = { tab: 'needs_you' as const, accountId: 'acc 2', query: 'a&b=c', sort: { key: 'likes' as const, dir: 'desc' as const } }
    expect(parsePostsView(postsViewSearch(view))).toEqual(view)
  })

  it('keeps other parameters and replaces its own', () => {
    const out = postsViewSearch({ ...DEFAULT_POSTS_VIEW, tab: 'scheduled' }, '?utm_source=x&status=draft&q=old')
    const params = new URLSearchParams(out)
    expect(params.get('utm_source')).toBe('x')
    expect(params.get('status')).toBe('scheduled')
    expect(params.has('q')).toBe(false)
  })
})

describe('postsListHref', () => {
  beforeEach(() => sessionStorage.clear())

  it('is the plain list when nothing was remembered', () => {
    expect(postsListHref('ws1')).toBe('/workspace/ws1/posts')
  })

  it('returns to the view last left in that workspace only', () => {
    rememberPostsView('ws1', '?status=draft&sort=when:desc')
    expect(postsListHref('ws1')).toBe('/workspace/ws1/posts?status=draft&sort=when%3Adesc')
    expect(postsListHref('ws2')).toBe('/workspace/ws2/posts')
  })

  it('forgets the view when the list went back to the default', () => {
    rememberPostsView('ws1', '?status=draft')
    rememberPostsView('ws1', '')
    expect(postsListHref('ws1')).toBe('/workspace/ws1/posts')
  })

  it('carries only the view parameters back', () => {
    rememberPostsView('ws1', '?utm_source=x&q=hello')
    expect(postsListHref('ws1')).toBe('/workspace/ws1/posts?q=hello')
  })
})
