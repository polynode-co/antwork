import type { PostHog } from 'posthog-js'
import {
  __resetPostHogReadyForTests,
  getPostHog,
  isPostHogReady,
  markPostHogReady,
  whenPostHogReady,
} from '@/lib/posthog-ready'

const client = { capture: jest.fn() } as unknown as PostHog

describe('posthog-ready', () => {
  beforeEach(() => {
    __resetPostHogReadyForTests()
  })

  it('starts not ready', () => {
    expect(isPostHogReady()).toBe(false)
    expect(getPostHog()).toBeNull()
  })

  it('hands every task the client it was opened with (nothing imports the SDK itself, #3355)', () => {
    const queued = jest.fn()
    whenPostHogReady(queued)

    markPostHogReady(client)
    const late = jest.fn()
    whenPostHogReady(late)

    expect(queued).toHaveBeenCalledWith(client)
    expect(late).toHaveBeenCalledWith(client)
    expect(getPostHog()).toBe(client)
  })

  it('runs a task immediately once ready', () => {
    markPostHogReady(client)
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

    markPostHogReady(client)

    expect(first).toHaveBeenCalledTimes(1)
    expect(second).toHaveBeenCalledTimes(1)
  })

  it('preserves the order tasks were queued in', () => {
    const order: string[] = []
    whenPostHogReady(() => order.push('a'))
    whenPostHogReady(() => order.push('b'))
    whenPostHogReady(() => order.push('c'))

    markPostHogReady(client)

    expect(order).toEqual(['a', 'b', 'c'])
  })

  it('does not re-run queued tasks when marked ready twice', () => {
    const task = jest.fn()
    whenPostHogReady(task)

    markPostHogReady(client)
    markPostHogReady(client)

    expect(task).toHaveBeenCalledTimes(1)
  })

  it('does not run a task that unsubscribed before init', () => {
    const kept = jest.fn()
    const dropped = jest.fn()

    whenPostHogReady(kept)
    const unsubscribe = whenPostHogReady(dropped)
    unsubscribe()

    markPostHogReady(client)

    expect(kept).toHaveBeenCalledTimes(1)
    expect(dropped).not.toHaveBeenCalled()
  })

  it('caps the queue so a never-loading SDK cannot leak', () => {
    const tasks = Array.from({ length: 60 }, () => jest.fn())
    tasks.forEach((task) => whenPostHogReady(task))

    markPostHogReady(client)

    // First 50 kept, overflow dropped rather than retained forever
    expect(tasks.slice(0, 50).every((t) => t.mock.calls.length === 1)).toBe(true)
    expect(tasks.slice(50).every((t) => t.mock.calls.length === 0)).toBe(true)
  })

  it('unsubscribing after ready is a no-op', () => {
    markPostHogReady(client)
    const task = jest.fn()

    const unsubscribe = whenPostHogReady(task)
    expect(() => unsubscribe()).not.toThrow()
    expect(task).toHaveBeenCalledTimes(1)
  })
})
