/**
 * Idempotency for the mutating API routes.
 *
 * The failure being prevented is the most visible one a publishing API has: a
 * caller whose request times out retries, and a second post appears on
 * LinkedIn. Every HTTP client retries, so this is not a hypothetical.
 *
 * Concurrency is the part worth testing rather than reasoning about. Two
 * identical requests arriving together must not both proceed, which is why
 * `beginIdempotent` is a transaction and not a read followed by a write.
 */

import {
  beginIdempotent,
  completeIdempotent,
  hashRequestBody,
  releaseIdempotent,
} from '@/lib/api-v1/idempotency'

let store: Map<string, Record<string, unknown>>

jest.mock('firebase-admin/firestore', () => ({ Timestamp: { fromDate: (d: Date) => ({ toDate: () => d }) } }))
jest.mock('@/lib/firebase-admin', () => {
  const docRef = (id: string) => ({
    id,
    update: jest.fn(async (patch: Record<string, unknown>) => {
      store.set(id, { ...(store.get(id) ?? {}), ...patch })
    }),
    delete: jest.fn(async () => {
      store.delete(id)
    }),
  })

  const adminDb = {
    collection: () => ({ doc: docRef }),
    // Serialised, which is what a real transaction gives us for these reads
    // and writes — the point is that the read and the write cannot interleave.
    runTransaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        get: async (ref: { id: string }) => ({
          exists: store.has(ref.id),
          data: () => store.get(ref.id),
        }),
        set: (ref: { id: string }, data: Record<string, unknown>) => {
          store.set(ref.id, data)
        },
      }),
    ),
  }

  return {
    getAdminDb: () => adminDb,
    adminDb,
  }
})

const BODY = { accounts: ['acc-li'], text: 'Shipped the API.' }

beforeEach(() => {
  store = new Map()
})

describe('the request hash', () => {
  it('ignores key order, so a reserialised body is not a different request', () => {
    expect(hashRequestBody({ a: 1, b: [2, { c: 3, d: 4 }] }))
      .toBe(hashRequestBody({ b: [2, { d: 4, c: 3 }], a: 1 }))
  })

  it('changes when the content changes', () => {
    expect(hashRequestBody(BODY)).not.toBe(hashRequestBody({ ...BODY, text: 'different' }))
  })

  it('does not confuse array order, which is meaningful', () => {
    expect(hashRequestBody({ accounts: ['a', 'b'] }))
      .not.toBe(hashRequestBody({ accounts: ['b', 'a'] }))
  })
})

describe('the lifecycle', () => {
  it('proceeds the first time a key is seen', async () => {
    const outcome = await beginIdempotent('user-1', 'k1', hashRequestBody(BODY))
    expect(outcome).toEqual({ kind: 'proceed', docId: expect.any(String) })
  })

  it('replays the stored response once the request has completed', async () => {
    const first = await beginIdempotent('user-1', 'k1', hashRequestBody(BODY))
    if (first.kind !== 'proceed') throw new Error('expected proceed')
    await completeIdempotent(first.docId, { status: 202, body: { posts: [{ id: 'post-1' }] } })

    const second = await beginIdempotent('user-1', 'k1', hashRequestBody(BODY))

    expect(second).toEqual({
      kind: 'replay',
      response: { status: 202, body: { posts: [{ id: 'post-1' }] } },
    })
  })

  it('reports in_flight while the first request is still running', async () => {
    await beginIdempotent('user-1', 'k1', hashRequestBody(BODY))
    const concurrent = await beginIdempotent('user-1', 'k1', hashRequestBody(BODY))

    // The whole point: the second caller is told to wait, not allowed to post.
    expect(concurrent).toEqual({ kind: 'in_flight' })
  })

  it('refuses a key reused for a different body', async () => {
    await beginIdempotent('user-1', 'k1', hashRequestBody(BODY))
    const reused = await beginIdempotent('user-1', 'k1', hashRequestBody({ ...BODY, text: 'other' }))

    expect(reused).toEqual({ kind: 'mismatch' })
  })

  it('reports a mismatch even after the first request completed', async () => {
    const first = await beginIdempotent('user-1', 'k1', hashRequestBody(BODY))
    if (first.kind !== 'proceed') throw new Error('expected proceed')
    await completeIdempotent(first.docId, { status: 202, body: {} })

    // Replaying the wrong answer would be worse than refusing.
    expect(await beginIdempotent('user-1', 'k1', hashRequestBody({ x: 1 })))
      .toEqual({ kind: 'mismatch' })
  })
})

describe('releasing the lock', () => {
  it('lets a retry through after the first attempt threw', async () => {
    const first = await beginIdempotent('user-1', 'k1', hashRequestBody(BODY))
    if (first.kind !== 'proceed') throw new Error('expected proceed')

    await releaseIdempotent(first.docId)

    // Without the release this answers `in_flight` until the key expires
    // tomorrow — and a retry is the correct response to a 500.
    expect((await beginIdempotent('user-1', 'k1', hashRequestBody(BODY))).kind).toBe('proceed')
  })
})

describe('scoping', () => {
  it('keeps two owners using the same key independent', async () => {
    await beginIdempotent('user-1', 'shared-key', hashRequestBody(BODY))
    const other = await beginIdempotent('user-2', 'shared-key', hashRequestBody(BODY))

    expect(other.kind).toBe('proceed')
  })

  it('never uses the raw key as the document id', async () => {
    await beginIdempotent('user-1', 'plain-text-key', hashRequestBody(BODY))
    expect([...store.keys()].every(k => !k.includes('plain-text-key'))).toBe(true)
  })
})
