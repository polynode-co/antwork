/**
 * Deleting a workspace in Settings switched to the next one while the page
 * was still on the deleted id. The workspace layout, finding the deleted one
 * still in the list, switched straight back, and every hook on the page read
 * it again: 404s on social-accounts, media, members and routines (#3584).
 * A tab left open on a deleted workspace kept reading it on every focus.
 *
 * This renders the real WorkspaceProvider, the real workspace layout and the
 * real `useSocialAccounts` through React DOM's reconciler (every component
 * renders nothing, so a stub container is enough), with the chrome stubbed,
 * and records which workspace ids are read after the delete.
 */
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

const W1 = { id: 'w1', name: 'Deleted', ownerId: 'u1' }
const W2 = { id: 'w2', name: 'Kept', ownerId: 'u1' }

let mockParam = 'w1'
let deletedOnServer = new Set<string>()
const accountReads: string[] = []
const postReads: string[] = []
const replaced: string[] = []
const user = { uid: 'u1', getIdToken: async () => 'token' }
const mockUpdateUserProfile = jest.fn(async () => {})

jest.mock('@/components/auth/auth-context', () => ({
  useAuth: () => ({ user, loading: false, updateUserProfile: mockUpdateUserProfile }),
}))
jest.mock('@/services/database-service', () => ({
  DatabaseService: {
    getWorkspacesByUser: async () => [W1, W2].filter((w) => !deletedOnServer.has(w.id)),
    getScheduledPostsByWorkspace: async (id: string) => {
      postReads.push(id)
      return []
    },
  },
}))
jest.mock('@/lib/socials/workspace-accounts-client', () => ({
  fetchWorkspaceAccounts: async (_user: unknown, id: string) => {
    accountReads.push(id)
    if (deletedOnServer.has(id)) throw Object.assign(new Error('gone'), { status: 404 })
    return { accounts: [], pending: [], creatorReadsReconnectAccountId: null }
  },
  onAccountsChanged: () => () => {},
  peekWorkspaceAccounts: () => null,
}))
jest.mock('@/lib/client-failure', () => ({ reportClientFailure: jest.fn() }))
jest.mock('@/lib/error-reporting', () => ({ reportHandledError: jest.fn() }))
jest.mock('@/lib/firebase', () => ({ auth: { currentUser: null } }))
jest.mock('next/navigation', () => ({
  useParams: () => ({ workspaceId: mockParam }),
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}))
jest.mock('@/i18n/routing', () => {
  const router = { replace: (href: string) => replaced.push(href), push: jest.fn() }
  return { useRouter: () => router }
})
jest.mock('@/hooks/use-safe-pathname', () => ({ useSafePathname: () => `/workspace/${mockParam}/settings` }))

function passThrough({ children }: { children?: React.ReactNode }) {
  return React.createElement(React.Fragment, null, children)
}
let notFoundShown = 0
jest.mock('@/components/ui/branded-loading', () => ({ BrandedLoading: () => null }))
jest.mock('@/components/workspace/workspace-not-found', () => ({
  WorkspaceNotFound: () => {
    notFoundShown++
    return null
  },
}))
jest.mock('@/components/workspace/workspace-error-boundary', () => ({ WorkspaceErrorBoundary: passThrough }))
jest.mock('@/components/ui/tooltip', () => ({ TooltipProvider: passThrough }))
jest.mock('@/components/ui/sidebar', () => ({ SidebarProvider: passThrough, SidebarInset: passThrough }))
jest.mock('@/components/navigation/app-sidebar', () => ({ AppSidebar: () => null }))
jest.mock('@/components/navigation/mobile-nav', () => ({ MobileTabBar: () => null }))
jest.mock('@/components/posts/failed-posts-banner', () => ({ FailedPostsBanner: () => null }))
jest.mock('@/components/socials/creator-reads-notice', () => ({ CreatorReadsNotice: () => null }))
jest.mock('@/components/billing/trial-ending-banner', () => ({ TrialEndingBanner: () => null }))
jest.mock('@/components/billing/past-due-banner', () => ({ PastDueBanner: () => null }))

import { WorkspaceProvider, useWorkspace } from '@/contexts/workspace-context'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import WorkspaceLayout from '@/app/[locale]/(app)/workspace/[workspaceId]/layout'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// `useSocialAccounts` re-reads when the tab comes back into view; the layout
// reads the sidebar cookie.
const visibilityListeners = new Set<() => void>()
;(globalThis as { document?: unknown }).document = {
  cookie: '',
  visibilityState: 'visible',
  addEventListener: (type: string, fn: () => void) => type === 'visibilitychange' && visibilityListeners.add(fn),
  removeEventListener: (_type: string, fn: () => void) => visibilityListeners.delete(fn),
}
;(globalThis as { window?: unknown }).window ??= {}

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

async function flush(rounds = 20) {
  for (let i = 0; i < rounds; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
  }
}

let ctx: ReturnType<typeof useWorkspace>
/** The context as it is now, from outside the layout (which unmounts the page). */
function Probe() {
  ctx = useWorkspace()
  return null
}
/** A settings-like page: the accounts every page reads, under the current workspace. */
function Page() {
  useSocialAccounts()
  return null
}

describe('a deleted workspace is not read again', () => {
  let root: Root
  const render = () =>
    act(async () =>
      root.render(
        React.createElement(
          WorkspaceProvider,
          null,
          React.createElement(Probe),
          React.createElement(WorkspaceLayout, null, React.createElement(Page))
        )
      )
    )
  /** What the router would do with the layout's `replace`. */
  const followReplace = async () => {
    const href = replaced.at(-1)
    const id = href?.match(/^\/workspace\/([^/]+)\//)?.[1]
    if (id) mockParam = id
    await render()
    await flush()
  }

  beforeEach(async () => {
    mockParam = 'w1'
    deletedOnServer = new Set()
    accountReads.length = 0
    postReads.length = 0
    replaced.length = 0
    notFoundShown = 0
    visibilityListeners.clear()
    root = createRoot(stubContainer())
    await render()
    await flush()
    expect(ctx.currentWorkspace?.id).toBe('w1')
    expect(accountReads).toContain('w1')
  })

  afterEach(async () => {
    await act(async () => root.unmount())
  })

  it('after a delete here, moves to the next workspace without reading the deleted one', async () => {
    deletedOnServer.add('w1')
    accountReads.length = 0
    postReads.length = 0

    // What DeleteWorkspaceSection does once `DELETE /api/workspace/w1` answers.
    await act(async () => ctx.leaveWorkspace('w1'))
    await flush()

    expect(replaced).toEqual(['/workspace/w2/home'])
    expect(ctx.currentWorkspace?.id).toBe('w2')
    expect(ctx.workspaces.map((w) => w.id)).toEqual(['w2'])

    await followReplace()

    expect(accountReads).not.toContain('w1')
    expect(postReads).not.toContain('w1')
    expect(accountReads).toContain('w2')
    expect(ctx.currentWorkspace?.id).toBe('w2')
    expect(notFoundShown).toBe(0)
  })

  it('a tab left open on a workspace deleted elsewhere leaves it after one 404, not on every focus', async () => {
    deletedOnServer.add('w1')
    accountReads.length = 0

    await act(async () => visibilityListeners.forEach((fn) => fn()))
    await flush()

    expect(accountReads).toEqual(['w1'])
    expect(replaced).toEqual(['/workspace/w2/home'])
    expect(ctx.currentWorkspace?.id).toBe('w2')

    await followReplace()
    await act(async () => visibilityListeners.forEach((fn) => fn()))
    await flush()

    expect(accountReads.filter((id) => id === 'w1')).toHaveLength(1)
    expect(ctx.currentWorkspace?.id).toBe('w2')
    expect(notFoundShown).toBe(0)
  })

  it('a list refresh in flight across the delete does not bring the deleted one back', async () => {
    await act(async () => ctx.leaveWorkspace('w1'))
    // The server has not caught up yet: its list still holds w1.
    await act(async () => ctx.refreshData())
    await flush()

    expect(ctx.workspaces.map((w) => w.id)).toEqual(['w2'])
  })

  it('a member gets the page; a workspace of another account gets the screen, and its page never mounts', async () => {
    expect(notFoundShown).toBe(0)

    accountReads.length = 0
    mockParam = 'someone-elses'
    await render()
    await flush()

    expect(notFoundShown).toBeGreaterThan(0)
    expect(accountReads).toEqual([])
    expect(postReads).not.toContain('someone-elses')
    expect(replaced).toEqual([])
  })
})

describe('DeleteWorkspaceSection', () => {
  const source = require('node:fs').readFileSync(
    require('node:path').join(process.cwd(), 'src/components/settings/workspace-sections.tsx'),
    'utf8'
  ) as string
  const remove = source.slice(source.indexOf('const remove = async'), source.indexOf('return (', source.indexOf('const remove = async')))

  it('leaves the deleted workspace through the context, and does not switch, navigate or refresh on its own', () => {
    expect(remove).toContain('leaveWorkspace(deletedId)')
    expect(remove).not.toContain('setCurrentWorkspace(')
    expect(remove).not.toContain('router.push(')
    expect(remove).not.toContain('refreshData(')
  })
})
