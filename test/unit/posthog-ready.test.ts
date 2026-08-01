import {
  __resetPostHogReadyForTests,
  isPostHogReady,
  markPostHogReady,
  whenPostHogReady,
} from '@/lib/posthog-ready'

describe('posthog-ready', () => {
  beforeEach(() => {
    __resetPostHogReadyForTests()
  })

  it('starts not ready', () => {
    expect(isPostHogReady()).toBe(false)
  })

  it('runs a task immediately once ready', () => {
    markPostHogReady()
    const task = jest.fn()

    whenPostHogReady(task)

    expect(task).toHaveBeenCalledTimes(1)
  })

  it('queues tasks fired before init and runs them on ready', () => {
    const first = jest.fn()
    const second = jest.fn()

    whenPostHogReady(first)
    whenPostHogReady(second)

    // This is the bug being fixed: nothing runs, but nothing is lost either
    expect(first).not.toHaveBeenCalled()
    expect(second).not.toHaveBeenCalled()

    markPostHogReady()

    expect(first).toHaveBeenCalledTimes(1)
    expect(second).toHaveBeenCalledTimes(1)
  })

  it('preserves the order tasks were queued in', () => {
    const order: string[] = []
    whenPostHogReady(() => order.push('a'))
    whenPostHogReady(() => order.push('b'))
    whenPostHogReady(() => order.push('c'))

    markPostHogReady()

    expect(order).toEqual(['a', 'b', 'c'])
  })

  it('does not re-run queued tasks when marked ready twice', () => {
    const task = jest.fn()
    whenPostHogReady(task)

    markPostHogReady()
    markPostHogReady()

    expect(task).toHaveBeenCalledTimes(1)
  })

  it('does not run a task that unsubscribed before init', () => {
    const kept = jest.fn()
    const dropped = jest.fn()

    whenPostHogReady(kept)
    const unsubscribe = whenPostHogReady(dropped)
    unsubscribe()

    markPostHogReady()

    expect(kept).toHaveBeenCalledTimes(1)
    expect(dropped).not.toHaveBeenCalled()
  })

  it('caps the queue so a never-loading SDK cannot leak', () => {
    const tasks = Array.from({ length: 60 }, () => jest.fn())
    tasks.forEach((task) => whenPostHogReady(task))

    markPostHogReady()

    // First 50 kept, overflow dropped rather than retained forever
    expect(tasks.slice(0, 50).every((t) => t.mock.calls.length === 1)).toBe(true)
    expect(tasks.slice(50).every((t) => t.mock.calls.length === 0)).toBe(true)
  })

  it('unsubscribing after ready is a no-op', () => {
    markPostHogReady()
    const task = jest.fn()

    const unsubscribe = whenPostHogReady(task)
    expect(() => unsubscribe()).not.toThrow()
    expect(task).toHaveBeenCalledTimes(1)
  })
})
