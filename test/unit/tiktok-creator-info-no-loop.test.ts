/**
 * The composer's TikTok Options panel fetches creator-info when a TikTok
 * account is selected. When that request failed (a 502), the old code cleared
 * its "already fetched" marker and the effect depended on the loading map, so
 * the `loading: false` that ended the failed request re-ran the effect and
 * fetched again: thousands of requests in minutes.
 *
 * This renders the real hook through React DOM's reconciler (a component that
 * renders nothing, so no DOM is needed beyond a stub container) and counts
 * requests while fetch keeps failing.
 */
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { useTiktokCreatorInfo } from '@/components/workspace/compose/use-tiktok-creator-info'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type HookResult = ReturnType<typeof useTiktokCreatorInfo>

function stubContainer(): Element {
  const noop = () => {}
  // `defaultView` is what React consults for focus/selection bookkeeping
  // around a commit; an empty one with no iframe class makes that a no-op.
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

// React DOM reads `window.event` to pick an update priority. A bare object
// (no `document`) keeps React's canUseDOM checks false.
;(globalThis as { window?: unknown }).window ??= {}

const CEILING = 25

const user = { getIdToken: async () => 'token' }

async function flush(rounds = 50) {
  for (let i = 0; i < rounds; i++) {
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 0))
    })
  }
}

describe('useTiktokCreatorInfo', () => {
  let root: Root
  let latest: HookResult
  const fetchMock = jest.fn()
  const originalFetch = global.fetch

  function Probe(props: { accountIds: string[]; onMax?: (id: string, s: number | null) => void }) {
    // A fresh inline callback every render, as a parent component would pass.
    latest = useTiktokCreatorInfo({
      accountIds: props.accountIds,
      user,
      workspaceId: 'ws1',
      onMaxDurationChange: (id, s) => props.onMax?.(id, s),
    })
    return null
  }

  async function render(accountIds: string[], onMax?: (id: string, s: number | null) => void) {
    await act(async () => {
      root.render(React.createElement(Probe, { accountIds, onMax }))
    })
  }

  beforeEach(() => {
    fetchMock.mockReset()
    // Past CEILING calls, answer with a request that never settles. A
    // regression to the loop then fails the count assertion (CEILING vs 1)
    // instead of hanging the suite in an act() that never drains.
    global.fetch = ((...args: unknown[]) =>
      fetchMock.mock.calls.length >= CEILING
        ? new Promise(() => {})
        : fetchMock(...args)) as unknown as typeof fetch
    root = createRoot(stubContainer())
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    global.fetch = originalFetch
  })

  it('requests a rejecting account once, not in a loop', async () => {
    fetchMock.mockRejectedValue(new Error('network'))
    await render(['tt1'])
    await flush()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(latest.failed.tt1).toBe(true)
    expect(latest.loading.tt1).toBe(false)
  })

  it('requests a 502 account once, not in a loop', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 502,
      json: async () => ({ error: 'Bad gateway' }),
    })
    await render(['tt1', 'tt2'])
    await flush()

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(latest.failed).toEqual({ tt1: true, tt2: true })
  })

  it('does not refetch a failed account on re-render or reselection', async () => {
    fetchMock.mockRejectedValue(new Error('network'))
    await render(['tt1'])
    await flush()
    await render([])
    await render(['tt1'])
    await flush()

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('"Try again" makes exactly one more request and recovers on success', async () => {
    fetchMock.mockRejectedValueOnce(new Error('network'))
    await render(['tt1'])
    await flush()
    expect(fetchMock).toHaveBeenCalledTimes(1)

    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ privacyLevelOptions: ['SELF_ONLY'], maxVideoPostDurationSec: 600 }),
    })
    await act(async () => latest.retry('tt1'))
    await flush()

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(latest.failed.tt1).toBeUndefined()
    expect(latest.creatorInfo.tt1?.privacyLevelOptions).toEqual(['SELF_ONLY'])
  })

  it('a still-failing retry stays at one request per press', async () => {
    fetchMock.mockRejectedValue(new Error('network'))
    await render(['tt1'])
    await flush()
    await act(async () => latest.retry('tt1'))
    await flush()

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(latest.failed.tt1).toBe(true)
  })

  it('on success fetches once and reports the max duration', async () => {
    const onMax = jest.fn()
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ privacyLevelOptions: ['PUBLIC_TO_EVERYONE'], maxVideoPostDurationSec: 300 }),
    })
    await render(['tt1'], onMax)
    await flush()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][0]).toBe('/api/socials/tiktok/creator-info?accountId=tt1&workspaceId=ws1')
    expect(onMax).toHaveBeenCalledWith('tt1', 300)
    expect(latest.creatorInfo.tt1?.privacyLevelOptions).toEqual(['PUBLIC_TO_EVERYONE'])
  })
})
