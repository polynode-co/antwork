/**
 * A fetch the browser cancels for a navigation rejects before `pagehide`
 * fires, so it used to be counted as a plain `network` failure, such as a
 * `subscription_context.load / network` event (#3000).
 */
const trackEvent = jest.fn()
jest.mock('@/lib/analytics', () => ({
  posthogAnalytics: { captureException: jest.fn() },
  trackEvent: (...args: unknown[]) => trackEvent(...args),
}))

type Globals = { window?: unknown; document?: unknown; navigator?: unknown }
const g = globalThis as Globals

function loadReporter(inBrowser: boolean) {
  const page = new EventTarget()
  if (inBrowser) {
    g.window = page
    g.document = { visibilityState: 'visible' }
    g.navigator = { onLine: true }
  }
  let mod!: typeof import('@/lib/client-failure')
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    mod = require('@/lib/client-failure')
  })
  return { page, report: () => mod.reportClientFailure(new TypeError('Failed to fetch'), 'subscription_context.load') }
}

const sent = () => trackEvent.mock.calls.map(([, props]) => (props as { reason: string }).reason)

describe('a network failure with no excuse yet', () => {
  beforeEach(() => {
    jest.useFakeTimers()
    trackEvent.mockClear()
  })
  afterEach(() => {
    jest.useRealTimers()
    delete g.window
    delete g.document
    delete g.navigator
  })

  it('is counted as navigating when the page leaves right after', () => {
    const { page, report } = loadReporter(true)

    expect(report()).toEqual({ reason: 'network', report: false })
    expect(sent()).toEqual([])

    jest.advanceTimersByTime(120)
    page.dispatchEvent(new Event('pagehide'))
    expect(sent()).toEqual(['navigating'])

    jest.advanceTimersByTime(10_000)
    expect(sent()).toEqual(['navigating'])
  })

  it('is counted as network when the page stays', () => {
    const { report } = loadReporter(true)

    report()
    jest.advanceTimersByTime(1999)
    expect(sent()).toEqual([])
    jest.advanceTimersByTime(1)
    expect(sent()).toEqual(['network'])
  })

  it('keeps the flow name on the delayed event', () => {
    const { report } = loadReporter(true)

    report()
    jest.advanceTimersByTime(2000)
    expect(trackEvent).toHaveBeenCalledWith('client_flow_failed', {
      flow: 'subscription_context.load',
      reason: 'network',
    })
  })

  it('is counted at once when the browser already names the reason', () => {
    const { report } = loadReporter(true)
    g.navigator = { onLine: false }

    report()
    expect(sent()).toEqual(['offline'])
  })

  it('is counted at once outside a browser', () => {
    const { report } = loadReporter(false)

    report()
    expect(sent()).toEqual(['network'])
  })
})

describe('retryNetworkOnce', () => {
  afterEach(() => {
    delete g.document
    delete g.navigator
  })

  const { retryNetworkOnce, ApiResponseError } = jest.requireActual('@/lib/client-failure') as typeof import('@/lib/client-failure')

  it('runs a dropped read a second time', async () => {
    const run = jest.fn().mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce('ok')

    await expect(retryNetworkOnce(run, 0)).resolves.toBe('ok')
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('gives up after the second failure', async () => {
    const run = jest.fn().mockRejectedValue(new TypeError('Load failed'))

    await expect(retryNetworkOnce(run, 0)).rejects.toThrow('Load failed')
    expect(run).toHaveBeenCalledTimes(2)
  })

  it("does not retry our server's own answer", async () => {
    const run = jest.fn().mockRejectedValue(new ApiResponseError('Forbidden', 403))

    await expect(retryNetworkOnce(run, 0)).rejects.toThrow('Forbidden')
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('does not retry while the machine is offline', async () => {
    g.document = { visibilityState: 'visible' }
    g.navigator = { onLine: false }
    const run = jest.fn().mockRejectedValue(new TypeError('Failed to fetch'))

    await expect(retryNetworkOnce(run, 0)).rejects.toThrow('Failed to fetch')
    expect(run).toHaveBeenCalledTimes(1)
  })
})
