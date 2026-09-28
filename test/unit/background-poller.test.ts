import { nextDelay, startBackgroundPoller, type PollOutcome } from '@/lib/background-poller'

/**
 * A bare 60s subscription poll keeps running on a sleeping laptop, and every
 * failed poll reports a `client_flow_failed` and an `$exception`. These pin
 * the three things that stop that: pause when away, back off on failure, and
 * resume at once when the user returns.
 */

// The unit suite runs under jest-environment-node: stand in the three browser
// globals the poller reads with Node's own EventTarget.
const fakeDocument = Object.assign(new EventTarget(), { visibilityState: 'visible' as string })
const fakeWindow = new EventTarget()
const fakeNavigator = { onLine: true }
const g = globalThis as unknown as Record<string, unknown>
const saved = { document: g.document, window: g.window, navigator: g.navigator }

beforeAll(() => {
  Object.defineProperty(globalThis, 'document', { configurable: true, value: fakeDocument })
  Object.defineProperty(globalThis, 'window', { configurable: true, value: fakeWindow })
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: fakeNavigator })
})
afterAll(() => {
  for (const [k, v] of Object.entries(saved)) {
    Object.defineProperty(globalThis, k, { configurable: true, value: v })
  }
})

function setVisibility(state: 'visible' | 'hidden') {
  fakeDocument.visibilityState = state
  fakeDocument.dispatchEvent(new Event('visibilitychange'))
}

function setOnline(online: boolean) {
  fakeNavigator.onLine = online
  fakeWindow.dispatchEvent(new Event(online ? 'online' : 'offline'))
}

async function flush() {
  await Promise.resolve()
  await Promise.resolve()
}

describe('nextDelay', () => {
  it('doubles per consecutive failure and caps', () => {
    expect(nextDelay(60_000, 900_000, 0)).toBe(60_000)
    expect(nextDelay(60_000, 900_000, 1)).toBe(120_000)
    expect(nextDelay(60_000, 900_000, 2)).toBe(240_000)
    expect(nextDelay(60_000, 900_000, 10)).toBe(900_000)
  })
})

describe('startBackgroundPoller', () => {
  beforeEach(() => {
    jest.useFakeTimers()
    setVisibility('visible')
    setOnline(true)
  })
  afterEach(() => {
    jest.useRealTimers()
  })

  it('runs on the interval while the user is here', async () => {
    const run = jest.fn(async (): Promise<PollOutcome> => 'ok')
    const poller = startBackgroundPoller({ intervalMs: 1000, maxIntervalMs: 8000, run })

    await jest.advanceTimersByTimeAsync(3000)
    expect(run).toHaveBeenCalledTimes(3)
    poller.stop()
  })

  it('backs off after consecutive failures and resets on success', async () => {
    const outcomes: PollOutcome[] = ['failed', 'failed', 'ok', 'ok']
    const run = jest.fn(async (): Promise<PollOutcome> => outcomes.shift() ?? 'ok')
    const poller = startBackgroundPoller({ intervalMs: 1000, maxIntervalMs: 8000, run })

    await jest.advanceTimersByTimeAsync(1000) // 1st run: failed → next in 2s
    expect(run).toHaveBeenCalledTimes(1)
    await jest.advanceTimersByTimeAsync(1999)
    expect(run).toHaveBeenCalledTimes(1)
    await jest.advanceTimersByTimeAsync(1) // 2nd run: failed → next in 4s
    expect(run).toHaveBeenCalledTimes(2)
    expect(poller.failureStreak()).toBe(2)
    await jest.advanceTimersByTimeAsync(4000) // 3rd run: ok → back to 1s
    expect(run).toHaveBeenCalledTimes(3)
    expect(poller.failureStreak()).toBe(0)
    await jest.advanceTimersByTimeAsync(1000)
    expect(run).toHaveBeenCalledTimes(4)
    poller.stop()
  })

  it('does not run while the tab is hidden, and runs once on return', async () => {
    const run = jest.fn(async (): Promise<PollOutcome> => 'ok')
    const poller = startBackgroundPoller({ intervalMs: 1000, maxIntervalMs: 8000, run })

    setVisibility('hidden')
    await jest.advanceTimersByTimeAsync(60_000)
    expect(run).toHaveBeenCalledTimes(0)

    setVisibility('visible')
    await flush()
    expect(run).toHaveBeenCalledTimes(1)
    poller.stop()
  })

  it('does not run while offline, and runs once when back online', async () => {
    const run = jest.fn(async (): Promise<PollOutcome> => 'ok')
    const poller = startBackgroundPoller({ intervalMs: 1000, maxIntervalMs: 8000, run })

    setOnline(false)
    await jest.advanceTimersByTimeAsync(60_000)
    expect(run).toHaveBeenCalledTimes(0)

    setOnline(true)
    await flush()
    expect(run).toHaveBeenCalledTimes(1)
    poller.stop()
  })

  it('stops for good', async () => {
    const run = jest.fn(async (): Promise<PollOutcome> => 'ok')
    const poller = startBackgroundPoller({ intervalMs: 1000, maxIntervalMs: 8000, run })
    poller.stop()
    setVisibility('visible')
    await jest.advanceTimersByTimeAsync(10_000)
    expect(run).not.toHaveBeenCalled()
  })
})
