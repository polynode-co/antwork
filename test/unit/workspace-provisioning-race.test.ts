/**
 * Two provisioning calls for one account, in flight together, make ONE
 * workspace (`createWorkspaceForUser` with `provision: true`).
 *
 * On 2026-10-29 a dev email-link signup got two "My brand" workspaces 120 ms
 * apart: two tabs had picked up the same sign-in and both POSTed the
 * provision. The adopt check and the write were two steps, and both calls
 * passed the check before either wrote.
 *
 * The Firestore fake below commits a transaction only if nothing it read has
 * changed since, and otherwise re-runs it, which is the guarantee Firestore
 * gives. Every read yields to the event loop, so concurrent calls interleave.
 */

type Doc = Record<string, unknown>

const store = new Map<string, Map<string, Doc>>()
const versions = new Map<string, number>()
let workspaceSeq = 0

const coll = (name: string) => {
  if (!store.has(name)) store.set(name, new Map())
  return store.get(name)!
}
const tick = () => new Promise((resolve) => setImmediate(resolve))
const version = (key: string) => versions.get(key) ?? 0
const bump = (key: string) => versions.set(key, version(key) + 1)

interface Ref {
  kind: 'doc'
  collection: string
  id: string
}
interface Query {
  kind: 'query'
  collection: string
  field: string
  op: string
  value: unknown
}

const matches = (q: Query, d: Doc) =>
  q.op === 'array-contains' ? ((d[q.field] as unknown[]) ?? []).includes(q.value) : d[q.field] === q.value

const runQuery = (q: Query) => ({
  docs: [...coll(q.collection).entries()]
    .filter(([, d]) => matches(q, d))
    .map(([id, d]) => ({ id, get: (f: string) => d[f] })),
})

const makeQuery = (collection: string) => (field: string, op: string, value: unknown) => {
  const q: Query = { kind: 'query', collection, field, op, value }
  return {
    ...q,
    get: async () => {
      await tick()
      return runQuery(q)
    },
  }
}

const db = {
  collection: (name: string) => ({
    where: makeQuery(name),
    doc: (id?: string): Ref => ({ kind: 'doc', collection: name, id: id ?? `ws-${++workspaceSeq}` }),
    add: async (data: Doc) => {
      await tick()
      const id = `ws-${++workspaceSeq}`
      coll(name).set(id, data)
      bump(`collection:${name}`)
      return { id }
    },
  }),
  runTransaction: async <T,>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
    for (let attempt = 0; attempt < 5; attempt++) {
      const reads = new Map<string, number>()
      const writes: Array<() => void> = []
      const tx = {
        get: async (target: Ref | Query) => {
          await tick()
          if (target.kind === 'doc') {
            const key = `doc:${target.collection}/${target.id}`
            reads.set(key, version(key))
            const data = coll(target.collection).get(target.id)
            return { exists: !!data, data: () => data }
          }
          reads.set(`collection:${target.collection}`, version(`collection:${target.collection}`))
          return runQuery(target)
        },
        create: (ref: Ref, data: Doc) =>
          writes.push(() => {
            if (coll(ref.collection).has(ref.id)) throw new Error('ALREADY_EXISTS')
            coll(ref.collection).set(ref.id, data)
            bump(`collection:${ref.collection}`)
            bump(`doc:${ref.collection}/${ref.id}`)
          }),
        set: (ref: Ref, data: Doc) =>
          writes.push(() => {
            coll(ref.collection).set(ref.id, data)
            bump(`collection:${ref.collection}`)
            bump(`doc:${ref.collection}/${ref.id}`)
          }),
      }
      const result = await fn(tx)
      await tick()
      // Commit is atomic here: no await between the check and the writes.
      if ([...reads].every(([key, v]) => version(key) === v)) {
        writes.forEach((w) => w())
        return result
      }
    }
    throw new Error('ABORTED: too much contention')
  },
}

jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => db }))
jest.mock('firebase-admin/firestore', () => ({ Timestamp: { now: () => '<now>' } }))
jest.mock('@/lib/signup-gate', () => ({
  checkNewSignup: async () => ({ held: false }),
  SignupHeldError: class extends Error {},
}))
jest.mock('@/lib/billing/plans-trial', () => ({ stampSignupTrial: async () => undefined }))
jest.mock('@/lib/billing/team-limits', () => ({
  ownerTeamLimits: async () => ({ workspaceLimit: null }),
  WorkspaceLimitError: class extends Error {},
}))

import { createWorkspaceForUser, PROVISION_LOCKS } from '@/lib/workspace-provisioning'

const workspacesOf = (userId: string) =>
  [...coll('workspaces').values()].filter((w) => (w.members as string[]).includes(userId))

beforeEach(() => {
  store.clear()
  versions.clear()
  workspaceSeq = 0
})

describe('first-workspace provisioning under concurrency', () => {
  it('two concurrent provisions make one workspace and both answer with it', async () => {
    const [a, b] = await Promise.all([
      createWorkspaceForUser({ userId: 'u1', provision: true }),
      createWorkspaceForUser({ userId: 'u1', provision: true }),
    ])

    expect(workspacesOf('u1')).toHaveLength(1)
    expect(a.workspaceId).toBe(b.workspaceId)
    // Exactly one of them created it; the other adopted it.
    expect([a.adopted, b.adopted].filter(Boolean)).toHaveLength(1)
    expect(coll(PROVISION_LOCKS).get('u1')).toEqual({ workspaceId: a.workspaceId, provisionedAt: '<now>' })
  })

  it('holds for a burst, not only a pair', async () => {
    const results = await Promise.all(
      Array.from({ length: 4 }, () => createWorkspaceForUser({ userId: 'u1', provision: true }))
    )
    expect(workspacesOf('u1')).toHaveLength(1)
    expect(new Set(results.map((r) => r.workspaceId)).size).toBe(1)
  })

  it('does not serialise different accounts against each other', async () => {
    await Promise.all([
      createWorkspaceForUser({ userId: 'u1', provision: true }),
      createWorkspaceForUser({ userId: 'u2', provision: true }),
    ])
    expect(workspacesOf('u1')).toHaveLength(1)
    expect(workspacesOf('u2')).toHaveLength(1)
  })

  it('provisions again once every earlier workspace is gone', async () => {
    const first = await createWorkspaceForUser({ userId: 'u1', provision: true })
    coll('workspaces').get(first.workspaceId)!.isActive = false
    const second = await createWorkspaceForUser({ userId: 'u1', provision: true })
    expect(second.workspaceId).not.toBe(first.workspaceId)
    expect(second.adopted).toBeUndefined()
  })

  it('leaves an explicit create alone: two named creates make two workspaces', async () => {
    await Promise.all([
      createWorkspaceForUser({ userId: 'u1', name: 'Brand A' }),
      createWorkspaceForUser({ userId: 'u1', name: 'Brand B' }),
    ])
    expect(workspacesOf('u1').map((w) => w.name).sort()).toEqual(['Brand A', 'Brand B'])
  })
})
