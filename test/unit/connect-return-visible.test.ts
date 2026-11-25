/**
 * #3336: a connect that opens the network's own app leaves the Connections page
 * loaded, so coming back is only the page being visible again. The
 * unfinished-connect check ran once per mount and never saw it: five
 * "Connect Instagram" presses in a row on an iPhone, none connected, no help
 * and no `social_connect_abandoned`. `watchConnectReturn` runs the same check
 * on that return.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { RETURN_SETTLE_MS, watchConnectReturn, type AbandonedConnect } from '@/lib/connections/connect-return'
import { clearPendingConnect, markConnectStarted } from '@/lib/connections/pending-connect'

type Listener = (event?: unknown) => void

/** A document or window that only knows how to listen and be told. */
function target() {
  const listeners = new Map<string, Set<Listener>>()
  return {
    visibilityState: 'visible',
    addEventListener(type: string, fn: Listener) {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type)!.add(fn)
    },
    removeEventListener(type: string, fn: Listener) {
      listeners.get(type)?.delete(fn)
    },
    fire(type: string, event?: unknown) {
      for (const fn of [...(listeners.get(type) ?? [])]) fn(event)
    },
    count() {
      return [...listeners.values()].reduce((n, s) => n + s.size, 0)
    },
  }
}

const store = new Map<string, string>()
beforeAll(() => {
  Object.defineProperty(globalThis, 'window', {
    value: {
      sessionStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
      },
    },
    configurable: true,
  })
})
afterAll(() => {
  delete (globalThis as unknown as { window?: unknown }).window
})
beforeEach(() => store.clear())

function page(search = '') {
  const doc = target()
  const win = target()
  const timers: Array<{ fn: () => void; ms: number; cleared: boolean }> = []
  const returned: AbandonedConnect[] = []
  const env = { search }
  const stop = watchConnectReturn(
    {
      doc,
      win,
      search: () => env.search,
      setTimer: (fn, ms) => timers.push({ fn, ms, cleared: false }) - 1,
      clearTimer: (id) => void (timers[id as number].cleared = true),
    },
    (abandoned) => returned.push(abandoned),
  )
  const elapse = () =>
    timers.forEach((t) => {
      if (!t.cleared) {
        t.cleared = true
        t.fn()
      }
    })
  const hide = () => {
    doc.visibilityState = 'hidden'
    doc.fire('visibilitychange')
  }
  const show = () => {
    doc.visibilityState = 'visible'
    doc.fire('visibilitychange')
  }
  return { doc, win, timers, returned, env, stop, elapse, hide, show }
}

describe('back on Connections from a connect that never left the page', () => {
  it.each(['instagram', 'linkedin'])('reports the unfinished %s connect once', (platform) => {
    const p = page()
    markConnectStarted(platform)
    p.hide()
    p.show()
    expect(p.timers.at(-1)?.ms).toBe(RETURN_SETTLE_MS)
    expect(p.returned).toEqual([])
    p.elapse()
    expect(p.returned).toEqual([{ platform, secondsAway: expect.any(Number) }])

    // Away and back again: the record was consumed, so nothing repeats.
    p.hide()
    p.show()
    p.elapse()
    expect(p.returned).toHaveLength(1)
  })

  it('reports each press of the button that came back empty', () => {
    const p = page()
    for (let i = 0; i < 3; i++) {
      markConnectStarted('instagram')
      p.hide()
      p.show()
      p.elapse()
    }
    expect(p.returned.map((r) => r.platform)).toEqual(['instagram', 'instagram', 'instagram'])
  })

  it('counts a bfcache restore (back button from the provider) as a return', () => {
    const p = page()
    markConnectStarted('facebook')
    p.hide()
    p.win.fire('pagehide')
    p.win.fire('pageshow', { persisted: true })
    p.elapse()
    expect(p.returned.map((r) => r.platform)).toEqual(['facebook'])
  })
})

describe('says nothing', () => {
  it('when the connect came back with an outcome', () => {
    const p = page()
    markConnectStarted('instagram')
    p.hide()
    p.env.search = '?success=instagram_connected'
    p.show()
    p.elapse()
    expect(p.returned).toEqual([])
    expect(store.size).toBe(0)
  })

  it('when an outcome already cleared the pending connect', () => {
    const p = page()
    markConnectStarted('instagram')
    p.hide()
    clearPendingConnect()
    p.show()
    p.elapse()
    expect(p.returned).toEqual([])
  })

  it('when the tab navigates away right after coming back (the callback on its way)', () => {
    const p = page()
    markConnectStarted('instagram')
    p.hide()
    p.show()
    p.win.fire('pagehide')
    p.elapse()
    expect(p.returned).toEqual([])
  })

  it('when the page was hidden with no connect pending', () => {
    const p = page()
    p.hide()
    markConnectStarted('instagram') // started in no way this page saw go away
    p.show()
    p.elapse()
    expect(p.returned).toEqual([])
  })

  it('after unmount, with every listener removed', () => {
    const p = page()
    markConnectStarted('instagram')
    p.hide()
    p.show()
    p.stop()
    p.elapse()
    expect(p.returned).toEqual([])
    expect(p.doc.count() + p.win.count()).toBe(0)
  })
})

describe('Connections wiring', () => {
  const tab = readFileSync(join(process.cwd(), 'src/components/workspace/socials-tab.tsx'), 'utf8')
  const handler = tab.slice(tab.indexOf('const showAbandonedConnect = '), tab.indexOf('const showAbandonedConnectRef'))

  it('the return watcher and the mount check show the same help', () => {
    expect(tab).toMatch(/watchConnectReturn\(\s*\{ doc: document, win: window, search: \(\) => window\.location\.search \},\s*\(abandoned\) => showAbandonedConnectRef\.current\(abandoned\)/)
    expect(tab).toMatch(/const abandoned = takeAbandonedConnect\(\);\s*if \(abandoned\) showAbandonedConnect\(abandoned\);/)
  })

  it('sends the event, reopens the Instagram check, and toasts other networks', () => {
    expect(handler).toContain('trackEvent(EVENTS.SOCIAL_CONNECT_ABANDONED')
    expect(handler).toMatch(/if \(abandoned\.platform === 'instagram'\) \{[\s\S]*setInstagramReturned\(true\);\s*setInstagramCheckOpen\(true\);[\s\S]*\} else \{\s*toast\.info\(\s*tErrorToasts\('connectAbandoned'/)
  })
})
