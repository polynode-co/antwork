/**
 * `provisionFirstWorkspaceOnce` (`src/lib/provision-first-workspace.ts`): one
 * provisioning request per account from the browser, across remounts of
 * `/workspace/new` and across tabs.
 */

import {
  provisionFirstWorkspaceOnce,
  provisionLockName,
  resetProvisionFirstWorkspace,
  type LockManagerLike,
  type ProvisionOutcome,
} from '@/lib/provision-first-workspace'

/** Web Locks in miniature: one holder per name, the rest queue in order. */
function fakeLocks(): LockManagerLike & { names: string[] } {
  const tails = new Map<string, Promise<unknown>>()
  const names: string[] = []
  return {
    names,
    request<T>(name: string, callback: () => Promise<T>): Promise<T> {
      names.push(name)
      const prev = tails.get(name) ?? Promise.resolve()
      const run = prev.then(callback, callback)
      tails.set(name, run.catch(() => undefined))
      return run
    },
  }
}

const ok = (workspaceId: string): ProvisionOutcome => ({ ok: true, workspaceId })

beforeEach(() => resetProvisionFirstWorkspace())

describe('provisionFirstWorkspaceOnce', () => {
  it('a remount while the request is in flight sends nothing new and gets the same answer', async () => {
    const send = jest.fn(async () => ok('ws-1'))
    const [a, b] = await Promise.all([
      provisionFirstWorkspaceOnce('u1', send, fakeLocks()),
      provisionFirstWorkspaceOnce('u1', send, fakeLocks()),
    ])
    expect(send).toHaveBeenCalledTimes(1)
    expect(a).toEqual(ok('ws-1'))
    expect(b).toEqual(ok('ws-1'))
  })

  it('a mount after success reuses the answer', async () => {
    const send = jest.fn(async () => ok('ws-1'))
    await provisionFirstWorkspaceOnce('u1', send, undefined)
    expect(await provisionFirstWorkspaceOnce('u1', send, undefined)).toEqual(ok('ws-1'))
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('forgets a refusal and a throw, so a retry sends again', async () => {
    const refused = jest.fn(async (): Promise<ProvisionOutcome> => ({ ok: false, status: 500 }))
    expect(await provisionFirstWorkspaceOnce('u1', refused, undefined)).toEqual({ ok: false, status: 500 })

    const throws = jest.fn(async (): Promise<ProvisionOutcome> => {
      throw new Error('network')
    })
    await expect(provisionFirstWorkspaceOnce('u1', throws, undefined)).rejects.toThrow('network')

    const send = jest.fn(async () => ok('ws-1'))
    expect(await provisionFirstWorkspaceOnce('u1', send, undefined)).toEqual(ok('ws-1'))
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('a second tab waits under the account lock until the first tab is done', async () => {
    const locks = fakeLocks()
    const order: string[] = []
    let releaseFirst!: () => void
    const firstTab = jest.fn(
      () =>
        new Promise<ProvisionOutcome>((resolve) => {
          order.push('tab1:start')
          releaseFirst = () => {
            order.push('tab1:end')
            resolve(ok('ws-1'))
          }
        })
    )
    // The second tab's request would reach the server only now, where the
    // provision adopts the workspace the first one made.
    const secondTab = jest.fn(async () => {
      order.push('tab2:start')
      return { ...ok('ws-1') }
    })

    const p1 = provisionFirstWorkspaceOnce('u1', firstTab, locks)
    // Another tab is another module instance: nothing shared but the lock.
    resetProvisionFirstWorkspace()
    const p2 = provisionFirstWorkspaceOnce('u1', secondTab, locks)

    await new Promise((r) => setImmediate(r))
    expect(order).toEqual(['tab1:start'])
    releaseFirst()
    await Promise.all([p1, p2])

    expect(order).toEqual(['tab1:start', 'tab1:end', 'tab2:start'])
    expect(locks.names).toEqual([provisionLockName('u1'), provisionLockName('u1')])
  })

  it('keeps accounts apart', async () => {
    const send = jest.fn(async () => ok('ws'))
    await Promise.all([
      provisionFirstWorkspaceOnce('u1', send, undefined),
      provisionFirstWorkspaceOnce('u2', send, undefined),
    ])
    expect(send).toHaveBeenCalledTimes(2)
  })
})
