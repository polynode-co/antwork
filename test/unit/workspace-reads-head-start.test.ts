/**
 * A workspace page's reads start as soon as the user is known (#358). The
 * workspace provider sits inside the auth guard, which renders nothing under
 * it until the subscription has answered, so the workspace list, then the
 * posts, used to start only after that round trip and one after the other.
 * `startWorkspaceReads` begins both early; the provider takes each answer once
 * instead of reading again, and falls back to its own read when the early one
 * failed or is stale.
 *
 * Renders the real provider through React DOM's reconciler (a consumer that
 * renders nothing, so a stub container is enough), with Firestore mocked.
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

const getWorkspacesByUser = jest.fn()
const getScheduledPostsByWorkspace = jest.fn()
const getPostsGlance = jest.fn()
jest.mock('@/services/database-service', () => ({
  DatabaseService: {
    getWorkspacesByUser: (...a: unknown[]) => getWorkspacesByUser(...a),
    getScheduledPostsByWorkspace: (...a: unknown[]) => getScheduledPostsByWorkspace(...a),
    getPostsGlance: (...a: unknown[]) => getPostsGlance(...a),
  },
}))
const user = { uid: 'u1' }
jest.mock('@/components/auth/auth-context', () => ({
  useAuth: () => ({ user, updateUserProfile: async () => undefined }),
}))
jest.mock('@/lib/firebase', () => ({ auth: { currentUser: null } }))
jest.mock('@/lib/client-failure', () => ({ reportClientFailure: jest.fn() }))
jest.mock('@/lib/error-reporting', () => ({ reportHandledError: jest.fn() }))

import { WorkspaceProvider, startWorkspaceReads, useWorkspace } from '@/contexts/workspace-context'
import { workspaceIdInPath } from '@/lib/workspaces/workspace-id-in-path'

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

const WORKSPACE = { id: 'w1', name: 'Nighthawk' }
let seen: ReturnType<typeof useWorkspace> | null = null

/** Opens the workspace once the list is in, as the workspace layout does. */
function Consumer() {
  const ctx = useWorkspace()
  React.useEffect(() => {
    seen = ctx
  })
  const { workspaces, currentWorkspace, setCurrentWorkspace } = ctx
  React.useEffect(() => {
    const found = workspaces.find((w) => w.id === 'w1')
    if (found && !currentWorkspace) void setCurrentWorkspace(found)
  }, [workspaces, currentWorkspace, setCurrentWorkspace])
  return null
}

async function mount(): Promise<Root> {
  const root = createRoot(stubContainer())
  await act(async () => {
    root.render(React.createElement(WorkspaceProvider, null, React.createElement(Consumer)))
  })
  // Let the reads and the effects after them settle.
  for (let i = 0; i < 5; i++) await act(async () => await new Promise((r) => setImmediate(r)))
  return root
}

beforeEach(() => {
  seen = null
  getWorkspacesByUser.mockReset().mockResolvedValue([WORKSPACE])
  getScheduledPostsByWorkspace.mockReset().mockResolvedValue([{ id: 'p1', status: 'failed' }])
})

it('takes the early reads instead of reading again', async () => {
  startWorkspaceReads('u1', 'w1')
  expect(getWorkspacesByUser).toHaveBeenCalledTimes(1)
  expect(getScheduledPostsByWorkspace).toHaveBeenCalledTimes(1)

  const root = await mount()
  expect(getWorkspacesByUser).toHaveBeenCalledTimes(1)
  expect(getScheduledPostsByWorkspace).toHaveBeenCalledTimes(1)
  expect(seen?.currentWorkspace?.id).toBe('w1')
  expect(seen?.scheduledPosts.map((p) => p.id)).toEqual(['p1'])
  expect(seen?.postsLoading).toBe(false)

  // A later refresh is a fresh read, never the early one again.
  await act(async () => await seen!.refreshData())
  expect(getWorkspacesByUser).toHaveBeenCalledTimes(2)
  await act(async () => root.unmount())
})

it('reads on its own when the early read failed', async () => {
  getWorkspacesByUser.mockRejectedValueOnce(new Error('permission-denied'))
  getScheduledPostsByWorkspace.mockRejectedValueOnce(new Error('permission-denied'))
  startWorkspaceReads('u1', 'w1')

  const root = await mount()
  expect(getWorkspacesByUser).toHaveBeenCalledTimes(2)
  expect(getScheduledPostsByWorkspace).toHaveBeenCalledTimes(2)
  expect(seen?.workspaces.map((w) => w.id)).toEqual(['w1'])
  expect(seen?.scheduledPosts.map((p) => p.id)).toEqual(['p1'])
  await act(async () => root.unmount())
})

it('does not use an early posts read made for another workspace', async () => {
  startWorkspaceReads('u1', 'other')
  const root = await mount()
  expect(getScheduledPostsByWorkspace.mock.calls.map((c) => c[0])).toEqual(['other', 'w1'])
  await act(async () => root.unmount())
})

describe('a page that lists no posts opens on the glance', () => {
  const GLANCE = { workspaceId: 'w1', open: [{ id: 'p1', status: 'failed' }], hasPosts: true }

  it('gives the glance while the posts are on their way, then drops it', async () => {
    let answerPosts!: (posts: unknown[]) => void
    getPostsGlance.mockReset().mockResolvedValue(GLANCE)
    getScheduledPostsByWorkspace.mockReset().mockReturnValue(new Promise((resolve) => (answerPosts = resolve)))
    startWorkspaceReads('u1', 'w1', { glanceFirst: true })
    // The full read waits its turn.
    expect(getScheduledPostsByWorkspace).not.toHaveBeenCalled()

    const root = await mount()
    expect(getScheduledPostsByWorkspace).toHaveBeenCalledTimes(1)
    expect(seen?.postsLoading).toBe(true)
    expect(seen?.postsGlance).toEqual(GLANCE)

    await act(async () => answerPosts([{ id: 'p1', status: 'failed' }, { id: 'p2', status: 'draft' }]))
    expect(seen?.postsLoading).toBe(false)
    expect(seen?.postsGlance).toBeNull()
    expect(seen?.scheduledPosts.map((p) => p.id)).toEqual(['p1', 'p2'])
    await act(async () => root.unmount())
  })

  it('still reads the posts when the glance failed', async () => {
    getPostsGlance.mockReset().mockRejectedValue(new Error('unavailable'))
    startWorkspaceReads('u1', 'w1', { glanceFirst: true })
    const root = await mount()
    expect(getScheduledPostsByWorkspace).toHaveBeenCalledTimes(1)
    expect(seen?.postsGlance).toBeNull()
    expect(seen?.scheduledPosts.map((p) => p.id)).toEqual(['p1'])
    await act(async () => root.unmount())
  })

  it('is asked for on Connections only', async () => {
    startWorkspaceReads('u1', 'w1')
    getPostsGlance.mockReset()
    const root = await mount()
    expect(getPostsGlance).not.toHaveBeenCalled()
    expect(seen?.postsGlance).toBeNull()
    await act(async () => root.unmount())
    const shell = readFileSync(join(process.cwd(), 'src/components/layout/app-layout-client.tsx'), 'utf8')
    expect(shell).toContain("const onConnections = pathname.endsWith('/connections')")
    expect(shell).toContain('{ glanceFirst: onConnections }')
  })
})

it('finds the workspace id in a signed-in address', () => {
  expect(workspaceIdInPath('/workspace/abc/compose')).toBe('abc')
  expect(workspaceIdInPath('/es/workspace/abc/settings')).toBe('abc')
  expect(workspaceIdInPath('/workspace/new')).toBeNull()
  expect(workspaceIdInPath('/home')).toBeNull()
  expect(workspaceIdInPath(null)).toBeNull()
})
