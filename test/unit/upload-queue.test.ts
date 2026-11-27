/**
 * Twenty files picked at once go up a few at a time, and each is handed back
 * the moment it settles (#3517).
 *
 * On 2026-11-27 twenty videos picked on a phone all started together, split
 * one slow uplink twenty ways, and all failed; the ones that landed waited on
 * the slowest before they reached the post.
 */
import { placeInPickOrder, settleInTurns, UPLOAD_CONCURRENCY } from '@/lib/media/upload-queue'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('settleInTurns', () => {
  it('runs at most the limit at once, and starts the next as one settles', async () => {
    const pending = Array.from({ length: 20 }, () => deferred<string>())
    const started: number[] = []
    const run = settleInTurns(pending, (d, index) => {
      started.push(index)
      return d.promise
    })
    await flush()
    expect(UPLOAD_CONCURRENCY).toBe(3)
    expect(started).toEqual([0, 1, 2])

    pending[1].resolve('one')
    await flush()
    expect(started).toEqual([0, 1, 2, 3])

    pending.forEach((d, i) => d.resolve(`file-${i}`))
    const results = await run
    expect(started).toHaveLength(20)
    expect(results[1]).toEqual({ status: 'fulfilled', value: 'one' })
    expect(results[19]).toEqual({ status: 'fulfilled', value: 'file-19' })
  })

  it('hands each file back as it settles, before the slowest one', async () => {
    const slow = deferred<string>()
    const settled: Array<[number, string]> = []
    const run = settleInTurns(
      ['slow', 'a', 'b', 'c'],
      (name) => (name === 'slow' ? slow.promise : Promise.resolve(name)),
      { onSettled: (result, index) => settled.push([index, result.status]) }
    )
    await flush()
    expect(settled).toEqual([[1, 'fulfilled'], [2, 'fulfilled'], [3, 'fulfilled']])
    slow.reject(new TypeError('Network request failed'))
    const results = await run
    expect(settled[3]).toEqual([0, 'rejected'])
    expect(results[0].status).toBe('rejected')
  })

  it('keeps going past a failure, and waits on beforeEach before each start', async () => {
    const gate = deferred<void>()
    const started: number[] = []
    const run = settleInTurns(
      [0, 1, 2],
      async (n) => {
        started.push(n)
        if (n === 0) throw new Error('refused')
        return n
      },
      { limit: 1, beforeEach: () => gate.promise }
    )
    await flush()
    expect(started).toEqual([])
    gate.resolve()
    const results = await run
    expect(started).toEqual([0, 1, 2])
    expect(results.map((r) => r.status)).toEqual(['rejected', 'fulfilled', 'fulfilled'])
  })
})

describe('placeInPickOrder', () => {
  it('keeps a batch in the order it was picked, whatever order it lands in', () => {
    const landed: (string | undefined)[] = [undefined, undefined, undefined]
    let post = ['old']
    landed[2] = 'c'
    post = placeInPickOrder(post, landed, 'c')
    expect(post).toEqual(['old', 'c'])
    landed[0] = 'a'
    post = placeInPickOrder(post, landed, 'a')
    expect(post).toEqual(['old', 'a', 'c'])
    landed[1] = 'b'
    post = placeInPickOrder(post, landed, 'b')
    expect(post).toEqual(['old', 'a', 'b', 'c'])
  })

  it('leaves out a batch file the user removed meanwhile, and keeps what they added after it', () => {
    // `a` landed and was removed from the post; a library file was added
    // after `c`; now `b` lands.
    const post = placeInPickOrder(['c', 'library'], ['a', 'b', 'c'], 'b')
    expect(post).toEqual(['b', 'c', 'library'])
  })
})
