/**
 * Deleting a post from its details page refreshed the workspace posts and
 * bumped the single-post read. The refreshed list no longer held the post, so
 * the hook fetched `GET /api/posts/<id>`, got 404 `post_not_found` and showed
 * the missing screen while the page left for the list (#3407).
 *
 * This renders the real hook through React DOM's reconciler (a component that
 * renders nothing, so a stub container is enough) with the workspace context
 * mocked, and counts the single-post reads.
 */
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { ScheduledPost } from '@/types/database'

const workspace: {
  scheduledPosts: ScheduledPost[]
  refreshPosts: jest.Mock
  currentWorkspace: { id: string }
  loading: boolean
  postsLoading: boolean
} = {
  scheduledPosts: [],
  refreshPosts: jest.fn(),
  currentWorkspace: { id: 'w1' },
  loading: false,
  postsLoading: false,
}
const user = { getIdToken: async () => 'token' }

jest.mock('@/contexts/workspace-context', () => ({ useWorkspace: () => workspace }))
jest.mock('@/components/auth/auth-context', () => ({ useAuth: () => ({ user }) }))
jest.mock('@/components/forms/shared/platform-selector', () => ({ useSocialAccounts: () => ({ allAccounts: [] }) }))
jest.mock('@/lib/client-failure', () => ({ reportClientFailure: jest.fn() }))

import { usePostDetails } from '@/components/posts/details/use-post-details'
import { answersPostGone } from '@/components/posts/details/post-gone'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function stubContainer(): Element {
  const noop = () => {}
  const defaultView = { HTMLIFrameElement: class {} }
  const ownerDocument = { addEventListener: noop, removeEventListener: noop, defaultView }
  return {
    nodeType: 1,
    nodeName: 'DIV',
    tagName: 'DIV',
    namespaceURI: 'http://www.w3.org/1999/xhtml',
    ownerDocument,
    addEventListener: noop,
    removeEventListener: noop,
    removeChild: noop,
    appendChild: noop,
    firstChild: null,
    lastChild: null,
    childNodes: [],
  } as unknown as Element
}
;(globalThis as { window?: unknown }).window ??= {}

async function flush(rounds = 20) {
  for (let i = 0; i < rounds; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
  }
}

const post = { id: 'p1', workspaceId: 'w1', status: 'draft', platform: 'linkedin' } as unknown as ScheduledPost

describe('usePostDetails after a delete', () => {
  let root: Root
  let latest: ReturnType<typeof usePostDetails>
  const fetchMock = jest.fn()
  const originalFetch = global.fetch

  function Probe() {
    latest = usePostDetails('w1', 'p1')
    return null
  }
  const render = () => act(async () => root.render(React.createElement(Probe)))

  beforeEach(() => {
    fetchMock.mockReset()
    fetchMock.mockResolvedValue({ ok: false, status: 404, json: async () => ({ code: 'post_not_found' }) })
    global.fetch = fetchMock as unknown as typeof fetch
    workspace.scheduledPosts = [post]
    // The refresh drops the deleted post from the list, as the real one does.
    workspace.refreshPosts = jest.fn(async () => {
      workspace.scheduledPosts = []
    })
    root = createRoot(stubContainer())
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    global.fetch = originalFetch
  })

  it('refreshes the list without reading the deleted post or showing the missing screen', async () => {
    await render()
    expect(latest.state.kind).toBe('ready')

    await act(async () => {
      await latest.deleted()
    })
    await render()
    await flush()

    expect(workspace.refreshPosts).toHaveBeenCalledTimes(1)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(latest.state.kind).toBe('loading')
  })

  it('still reads a post the list does not hold (the guard is only for a deleted one)', async () => {
    workspace.scheduledPosts = []
    await render()
    await flush()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0][0])).toContain('/api/posts/p1')
    expect(latest.state.kind).toBe('missing')
  })

  it('reload after another action re-reads as before', async () => {
    await render()
    await act(async () => {
      await latest.reload()
    })
    await render()
    await flush()

    // The list dropped the post without a delete from this page: the read runs.
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

/**
 * A post deleted elsewhere (MCP, the API, another tab) stayed in the list an
 * open tab loaded earlier, so its page showed it as live while every panel's
 * read answered 404 `post_not_found` (#3680).
 */
describe('usePostDetails for a post deleted elsewhere', () => {
  let root: Root
  let latest: ReturnType<typeof usePostDetails>
  const fetchMock = jest.fn()
  const originalFetch = global.fetch
  const published = { ...post, status: 'published' } as unknown as ScheduledPost

  function Probe() {
    latest = usePostDetails('w1', 'p1')
    return null
  }
  const render = () => act(async () => root.render(React.createElement(Probe)))

  beforeEach(() => {
    fetchMock.mockReset()
    global.fetch = fetchMock as unknown as typeof fetch
    // The list still holds the post: it was loaded before the delete.
    workspace.scheduledPosts = [published]
    workspace.refreshPosts = jest.fn(async () => {
      workspace.scheduledPosts = []
    })
    root = createRoot(stubContainer())
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    global.fetch = originalFetch
  })

  it('shows the missing screen once a panel says the post is gone, and refreshes the list once', async () => {
    await render()
    expect(latest.state.kind).toBe('ready')

    // Two panels answer 404 in the same tick.
    await act(async () => {
      latest.gone()
      latest.gone()
    })
    await render()
    await flush()

    expect(latest.state.kind).toBe('missing')
    expect(workspace.refreshPosts).toHaveBeenCalledTimes(1)
    // The refreshed list no longer holds it, and it is not read again.
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('keeps #3407: a post deleted from this page leaves for the list, never the missing screen', async () => {
    await render()
    await act(async () => {
      await latest.deleted()
    })
    // A panel's read in flight answers 404 after this page's own delete.
    await act(async () => {
      latest.gone()
    })
    await render()
    await flush()

    expect(latest.state.kind).toBe('loading')
    expect(workspace.refreshPosts).toHaveBeenCalledTimes(1)
  })

  it('keeps the same gone() across renders, so panels do not read again', async () => {
    await render()
    const first = latest.gone
    workspace.scheduledPosts = [{ ...published }]
    await render()
    expect(latest.gone).toBe(first)
  })
})

describe('answersPostGone', () => {
  const answer = (status: number, body: unknown) =>
    ({ status, clone: () => ({ json: async () => body }) }) as unknown as Response

  it('is true only for 404 post_not_found', async () => {
    await expect(answersPostGone(answer(404, { code: 'post_not_found' }))).resolves.toBe(true)
    await expect(answersPostGone(answer(404, { error: 'not_own_post', code: 'not_own_post' }))).resolves.toBe(false)
    await expect(answersPostGone(answer(403, { code: 'post_not_found' }))).resolves.toBe(false)
    await expect(answersPostGone(answer(404, null))).resolves.toBe(false)
  })

  it('treats a body that will not parse as not gone', async () => {
    const res = { status: 404, clone: () => ({ json: async () => { throw new Error('html') } }) } as unknown as Response
    await expect(answersPostGone(res)).resolves.toBe(false)
  })
})
