/**
 * The two pieces of state that have to outlive a social connect's round trip.
 *
 * - `pending-picker`: the account picker a callback asked for, which must
 *   survive the Connections page being remounted after its URL was stripped
 *   (prd 2026-09-17: four YouTube pickers opened and vanished in four minutes).
 * - `pending-connect`: the connect the browser started, so a return with no
 *   outcome at all can be told apart from one that never happened
 *   (prd 2026-09-16 LinkedIn, 2026-09-20 Facebook: no callback, no event).
 */

type Store = Record<string, string>

function installWindow(store: Store = {}) {
  const sessionStorage = {
    getItem: (k: string) => (k in store ? store[k] : null),
    setItem: (k: string, v: string) => {
      store[k] = v
    },
    removeItem: (k: string) => {
      delete store[k]
    },
  }
  ;(globalThis as unknown as { window: unknown }).window = { sessionStorage }
  return store
}

function removeWindow() {
  delete (globalThis as unknown as { window?: unknown }).window
}

describe('pending picker', () => {
  beforeEach(() => {
    jest.resetModules()
    installWindow()
  })
  afterEach(removeWindow)

  it('survives a remount: what was held is what a fresh mount reads', async () => {
    const { holdPendingPicker, readPendingPicker } = await import('@/lib/connections/pending-picker')
    holdPendingPicker('youtube', 'youtube_123', 1_000)
    // A remount reads it again, as many times as it happens.
    expect(readPendingPicker(2_000)).toEqual({ platform: 'youtube', sessionId: 'youtube_123' })
    expect(readPendingPicker(3_000)).toEqual({ platform: 'youtube', sessionId: 'youtube_123' })
  })

  it('is gone once the picker closes or connects', async () => {
    const { holdPendingPicker, readPendingPicker, releasePendingPicker } = await import(
      '@/lib/connections/pending-picker'
    )
    holdPendingPicker('linkedin', 'linkedin_1', 1_000)
    releasePendingPicker()
    expect(readPendingPicker(1_001)).toBeNull()
  })

  it('expires with the oauth_sessions document it points at', async () => {
    const { holdPendingPicker, readPendingPicker, PICKER_SESSION_TTL_MS } = await import(
      '@/lib/connections/pending-picker'
    )
    holdPendingPicker('facebook', 'facebook_1', 0)
    expect(readPendingPicker(PICKER_SESSION_TTL_MS + 1)).toBeNull()
  })

  it('never holds anything on the server, where module state is shared across users', async () => {
    removeWindow()
    const { holdPendingPicker, readPendingPicker } = await import('@/lib/connections/pending-picker')
    holdPendingPicker('youtube', 'someone_elses', 0)
    expect(readPendingPicker(1)).toBeNull()
  })
})

describe('pending connect', () => {
  afterEach(removeWindow)

  it('reports a connect that came back with no outcome, once', async () => {
    installWindow()
    const { markConnectStarted, takeAbandonedConnect } = await import('@/lib/connections/pending-connect')
    markConnectStarted('linkedin', 10_000)
    expect(takeAbandonedConnect(29_000)).toEqual({ platform: 'linkedin', secondsAway: 19, startedAt: 10_000 })
    expect(takeAbandonedConnect(30_000)).toBeNull()
  })

  it('reports nothing once an outcome cleared it', async () => {
    installWindow()
    const { markConnectStarted, clearPendingConnect, takeAbandonedConnect } = await import(
      '@/lib/connections/pending-connect'
    )
    markConnectStarted('youtube', 0)
    clearPendingConnect()
    expect(takeAbandonedConnect(1_000)).toBeNull()
  })

  it('ignores a connect started too long ago to still be the thing on their mind', async () => {
    installWindow()
    const { markConnectStarted, takeAbandonedConnect, PENDING_CONNECT_TTL_MS } = await import(
      '@/lib/connections/pending-connect'
    )
    markConnectStarted('facebook', 0)
    expect(takeAbandonedConnect(PENDING_CONNECT_TTL_MS + 1)).toBeNull()
  })

  it('survives garbage in storage and blocked storage without throwing', async () => {
    const store = installWindow({ 'antwork:pending-social-connect': '{not json' })
    const { takeAbandonedConnect, markConnectStarted } = await import('@/lib/connections/pending-connect')
    expect(takeAbandonedConnect(0)).toBeNull()
    expect(store['antwork:pending-social-connect']).toBeUndefined()

    ;(globalThis as unknown as { window: unknown }).window = {
      get sessionStorage(): Storage {
        throw new Error('SecurityError')
      },
    }
    expect(() => markConnectStarted('x')).not.toThrow()
    expect(takeAbandonedConnect()).toBeNull()
  })
})
