/**
 * "Choose accounts" in the plan-ended banner did nothing on Connections
 * (#3595): it linked to `/workspace/:id/connections`, the page itself, and
 * the picker opens only on `?choose=active`, once per mount. The banner now
 * links to `?choose=active`, and every arrival on it opens the picker, a
 * second press after closing it too.
 *
 * The hook renders through React DOM's reconciler on a stub container (it
 * renders nothing); `useSearchParams` and `history.replaceState` stand in for
 * Next's router, which syncs the hook with a `replaceState`.
 */
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

let search = ''
jest.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(search) }))
jest.mock('next-intl', () => ({ useTranslations: () => (k: string) => k, useLocale: () => 'en' }))
jest.mock('sonner', () => ({ toast: { warning: jest.fn() } }))
jest.mock('@/i18n/routing', () => ({ Link: () => null }))
jest.mock('@/components/auth/auth-context', () => ({ useAuth: () => ({ user: null }) }))
jest.mock('@/contexts/workspace-context', () => ({ useWorkspace: () => ({ currentWorkspace: null }) }))
jest.mock('@/hooks/use-safe-pathname', () => ({ useSafePathname: () => null }))

import { useChooseActiveParam } from '@/components/connections/use-choose-active-param'
import { trialEndedLink } from '@/components/billing/trial-ending-banner'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('the ended banner link', () => {
  const ended = { kind: 'trial' as const, accountsActive: 2, accountsPaused: 1 }

  it('opens the active-accounts picker when something is paused', () => {
    expect(trialEndedLink(ended, 'ws1')).toEqual({
      href: '/workspace/ws1/connections?choose=active',
      label: 'choose',
    })
  })

  it('opens Connections to connect one when nothing is connected', () => {
    expect(trialEndedLink({ ...ended, accountsActive: 0, accountsPaused: 0 }, 'ws1')).toEqual({
      href: '/workspace/ws1/connections',
      label: 'connect',
    })
  })

  it('opens the plans when nothing is paused', () => {
    const link = trialEndedLink({ ...ended, accountsPaused: 0 }, 'ws1')
    expect(link.label).toBe('plans')
    expect(link.href).not.toContain('connections')
  })
})

function stubContainer(): Element {
  const noop = () => {}
  const ownerDocument = { addEventListener: noop, removeEventListener: noop, defaultView: { HTMLIFrameElement: class {} } }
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

describe('?choose=active on Connections', () => {
  let root: Root
  let opened = 0
  const open = () => {
    opened++
  }
  function Page() {
    useChooseActiveParam(open)
    return null
  }
  const render = () => act(() => root.render(React.createElement(Page)))
  /** A soft navigation: Next re-renders the page with the new search params. */
  const navigate = async (to: string) => {
    search = to
    await render()
  }

  beforeEach(() => {
    opened = 0
    search = ''
    ;(globalThis as { document?: unknown }).document = { addEventListener: () => {}, removeEventListener: () => {} }
    ;(globalThis as { window?: unknown }).window = {
      location: {
        pathname: '/en/workspace/ws1/connections',
        get search() {
          return search ? `?${search}` : ''
        },
      },
      history: {
        replaceState: (_state: unknown, _title: string, url: string) => {
          search = url.split('?')[1] ?? ''
        },
      },
    }
    root = createRoot(stubContainer())
  })
  afterEach(() => act(() => root.unmount()))

  it('opens the picker, cleans the URL, and opens it again on the next press', async () => {
    await render()
    expect(opened).toBe(0)

    await navigate('choose=active&tab=x')
    expect(opened).toBe(1)
    expect(search).toBe('tab=x')
    // Next's router syncs useSearchParams with the replaceState.
    await render()
    expect(opened).toBe(1)

    // The picker was closed; the banner's link is pressed again.
    await navigate('choose=active')
    expect(opened).toBe(2)
    expect(search).toBe('')
  })
})
