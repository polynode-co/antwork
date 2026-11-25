/**
 * When public pages start what the first paint must not wait for: the PostHog
 * SDK and the full stylesheet (#3355). After `load` and an idle moment, at the
 * first interaction, or after a cap, once.
 */
import { IDLE_TIMEOUT_MS, LOAD_TIMEOUT_MS, afterFirstPaint, onFirstInteraction } from '@/lib/after-first-paint'

type Listener = () => void

function fakeWindow({ readyState = 'loading', idle = true }: { readyState?: DocumentReadyState; idle?: boolean } = {}) {
  const listeners = new Map<string, Set<Listener>>()
  const idleCallbacks: Array<() => void> = []
  const win = {
    document: { readyState },
    addEventListener: (name: string, fn: Listener) => {
      if (!listeners.has(name)) listeners.set(name, new Set())
      listeners.get(name)!.add(fn)
    },
    removeEventListener: (name: string, fn: Listener) => listeners.get(name)?.delete(fn),
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms) as unknown as number,
    clearTimeout: (id: number) => clearTimeout(id as unknown as NodeJS.Timeout),
    ...(idle
      ? {
          requestIdleCallback: (fn: () => void) => {
            idleCallbacks.push(fn)
            return idleCallbacks.length
          },
          cancelIdleCallback: jest.fn(),
        }
      : {}),
  }
  const dispatch = (name: string) => [...(listeners.get(name) ?? [])].forEach((fn) => fn())
  const runIdle = () => idleCallbacks.splice(0).forEach((fn) => fn())
  const listenerCount = () => [...listeners.values()].reduce((n, set) => n + set.size, 0)
  return { win: win as unknown as Parameters<typeof afterFirstPaint>[1], dispatch, runIdle, listenerCount }
}

describe('afterFirstPaint', () => {
  beforeEach(() => jest.useFakeTimers())
  afterEach(() => jest.useRealTimers())

  it('waits for load and then an idle moment', () => {
    const { win, dispatch, runIdle } = fakeWindow()
    const start = jest.fn()
    afterFirstPaint(start, win)

    expect(start).not.toHaveBeenCalled()
    dispatch('load')
    expect(start).not.toHaveBeenCalled()
    runIdle()
    expect(start).toHaveBeenCalledTimes(1)
  })

  it('goes straight to the idle wait when the page has already loaded', () => {
    const { win, runIdle } = fakeWindow({ readyState: 'complete' })
    const start = jest.fn()
    afterFirstPaint(start, win)
    runIdle()
    expect(start).toHaveBeenCalledTimes(1)
  })

  it('uses the next task where there is no requestIdleCallback (Safari)', () => {
    const { win, dispatch } = fakeWindow({ idle: false })
    const start = jest.fn()
    afterFirstPaint(start, win)
    dispatch('load')
    jest.advanceTimersByTime(0)
    expect(start).toHaveBeenCalledTimes(1)
  })

  it('starts at the first pointer or key press, so a visitor about to leave is still counted', () => {
    for (const event of ['pointerdown', 'keydown']) {
      const { win, dispatch } = fakeWindow()
      const start = jest.fn()
      afterFirstPaint(start, win)
      dispatch(event)
      expect(start).toHaveBeenCalledTimes(1)
    }
  })

  it(`does not wait for load past ${LOAD_TIMEOUT_MS} ms`, () => {
    const { win } = fakeWindow()
    const start = jest.fn()
    afterFirstPaint(start, win)
    jest.advanceTimersByTime(LOAD_TIMEOUT_MS - 1)
    expect(start).not.toHaveBeenCalled()
    jest.advanceTimersByTime(1)
    expect(start).toHaveBeenCalledTimes(1)
  })

  it('starts once, and stops listening once it has', () => {
    const { win, dispatch, runIdle, listenerCount } = fakeWindow()
    const start = jest.fn()
    afterFirstPaint(start, win)
    dispatch('pointerdown')
    dispatch('keydown')
    dispatch('load')
    runIdle()
    jest.advanceTimersByTime(LOAD_TIMEOUT_MS + IDLE_TIMEOUT_MS)
    expect(start).toHaveBeenCalledTimes(1)
    expect(listenerCount()).toBe(0)
  })

  it('never starts once cancelled', () => {
    const { win, dispatch, runIdle, listenerCount } = fakeWindow()
    const start = jest.fn()
    afterFirstPaint(start, win)()
    dispatch('load')
    runIdle()
    dispatch('pointerdown')
    jest.advanceTimersByTime(LOAD_TIMEOUT_MS)
    expect(start).not.toHaveBeenCalled()
    expect(listenerCount()).toBe(0)
  })
})

describe('onFirstInteraction', () => {
  beforeEach(() => jest.useFakeTimers())
  afterEach(() => jest.useRealTimers())

  it('starts at the first pointer or key press only, once', () => {
    const { win, dispatch, runIdle, listenerCount } = fakeWindow({ readyState: 'complete' })
    const start = jest.fn()
    onFirstInteraction(start, win)
    dispatch('load')
    runIdle()
    jest.advanceTimersByTime(LOAD_TIMEOUT_MS * 10)
    // A visitor who only looks never pays for it.
    expect(start).not.toHaveBeenCalled()
    dispatch('keydown')
    dispatch('pointerdown')
    expect(start).toHaveBeenCalledTimes(1)
    expect(listenerCount()).toBe(0)
  })

  it('never starts once cancelled', () => {
    const { win, dispatch, listenerCount } = fakeWindow()
    const start = jest.fn()
    onFirstInteraction(start, win)()
    dispatch('pointerdown')
    expect(start).not.toHaveBeenCalled()
    expect(listenerCount()).toBe(0)
  })
})
