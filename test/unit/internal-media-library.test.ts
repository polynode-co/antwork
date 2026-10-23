/**
 * `src/lib/media/library.ts` behind the internal `list-media` and
 * `delete-media` routes: MCP `list_media` / `delete_media` once
 * `MEDIA_LIBRARY_VIA_NEXT` is on.
 *
 * `test/fixtures/media-library-contract.json` holds a store, the tool calls,
 * what the agent sends the route for each (`request`), what its Python path
 * answers (`expected`) and what that call left in the store (`writes`), all
 * written by `agent-service/tests/mcp/test_media_library_via_next.py`. `route`
 * is this route's answer, written here with `MEDIA_LIBRARY_CONTRACT_WRITE=1`;
 * the route must leave exactly the same `writes`, and the pytest feeds `route`
 * to the tool with the switch on and requires the switch-off result.
 */

import { readFileSync, writeFileSync } from 'fs'
import { join } from 'path'

type Doc = Record<string, unknown>
interface Case {
  name: string
  kind: 'list' | 'delete'
  workspaceId: string
  args: Doc
  request: Doc
  expected: Doc
  writes: Record<string, Record<string, unknown>>
  route?: { status: number; body: Doc }
}

const FIXTURE_PATH = join(process.cwd(), 'test/fixtures/media-library-contract.json')
const fixture = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as {
  actorId: string
  store: Record<string, Record<string, Doc>>
  workspaces: Record<string, { ownerId: string }>
  cases: Case[]
}
const RECORD = process.env.MEDIA_LIBRARY_CONTRACT_WRITE === '1'
const SERVER_TIME = '__server_timestamp__'

/** A Firestore Timestamp as far as these reads go. */
class FakeTs {
  constructor(readonly iso: string) {}
  get seconds() {
    return Math.floor(Date.parse(this.iso) / 1000)
  }
  get nanoseconds() {
    const frac = this.iso.match(/\.(\d+)Z$/)?.[1] ?? ''
    return Number((frac + '000000000').slice(0, 9))
  }
  toDate() {
    return new Date(Date.parse(this.iso))
  }
  toMillis() {
    return Date.parse(this.iso)
  }
}
const SERVER_TIMESTAMP = { __serverTimestamp: true }

const decode = (value: unknown): unknown => {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const o = value as Doc
    if (Object.keys(o).length === 1 && typeof o.__ts === 'string') return new FakeTs(o.__ts)
    return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, decode(v)]))
  }
  if (Array.isArray(value)) return value.map(decode)
  return value
}
const encode = (value: unknown): unknown => {
  if (value === SERVER_TIMESTAMP) return SERVER_TIME
  if (value instanceof FakeTs) return { __ts: value.iso }
  return value
}
const order = (a: FakeTs, b: FakeTs) => a.seconds - b.seconds || a.nanoseconds - b.nanoseconds

let store: Record<string, Record<string, Doc>>
let log: Record<string, Record<string, unknown>>

function snap(coll: string, id: string) {
  // A snapshot is the document as read: a later write does not change it.
  const data = store[coll][id] === undefined ? undefined : { ...store[coll][id] }
  return {
    id,
    exists: data !== undefined,
    data: () => (data === undefined ? undefined : { ...data }),
    get: (f: string) => data?.[f],
    ref: {
      update: async (patch: Doc) => {
        Object.assign(store[coll][id], patch)
        log[coll] = log[coll] ?? {}
        log[coll][id] = { ...((log[coll][id] as Doc) ?? {}), ...Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, encode(v)])) }
      },
      delete: async () => {
        delete store[coll][id]
        log[coll] = log[coll] ?? {}
        log[coll][id] = null
      },
    },
  }
}

type Snap = ReturnType<typeof snap>

function query(coll: string, filters: Array<[string, unknown]> = [], ordered?: string, after?: Snap, limit?: number): unknown {
  const make = (next: Partial<{ filters: Array<[string, unknown]>; ordered: string; after: Snap; limit: number }>) =>
    query(coll, next.filters ?? filters, next.ordered ?? ordered, next.after ?? after, next.limit ?? limit)
  return {
    where: (f: string, op: string, v: unknown) => {
      if (op !== '==') throw new Error(`op ${op}`)
      return make({ filters: [...filters, [f, v]] })
    },
    orderBy: (f: string, dir: string) => {
      if (dir !== 'desc') throw new Error(`dir ${dir}`)
      return make({ ordered: f })
    },
    startAfter: (s: Snap) => make({ after: s }),
    limit: (n: number) => make({ limit: n }),
    get: async () => {
      let ids = Object.keys(store[coll])
        .sort()
        .filter((id) => filters.every(([f, v]) => store[coll][id][f] === v))
      if (ordered) {
        ids = ids.filter((id) => store[coll][id][ordered] instanceof FakeTs)
        const cmp = (a: string, b: string) =>
          order(store[coll][b][ordered] as FakeTs, store[coll][a][ordered] as FakeTs) || b.localeCompare(a)
        ids.sort(cmp)
        if (after) {
          const key = after.data()![ordered] as FakeTs
          ids = ids.filter((id) => {
            const c = order(key, store[coll][id][ordered] as FakeTs)
            return c > 0 || (c === 0 && id < after.id)
          })
        }
      }
      if (limit !== undefined) ids = ids.slice(0, limit)
      return { docs: ids.map((id) => snap(coll, id)) }
    },
  }
}

jest.mock('firebase-admin/firestore', () => ({
  FieldPath: { documentId: () => '__name__' },
  FieldValue: { serverTimestamp: () => SERVER_TIMESTAMP },
  Timestamp: { fromMillis: (m: number) => ({ __millis: m }) },
}))
jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: jest.fn(async () => true) }))
jest.mock('@/lib/workspace-access', () => ({
  workspaceBillingOwner: jest.fn(async (_workspaceId: string, actorId: string) => actorId),
  isWorkspaceMember: jest.fn(async (actor: string, wid: string) => fixture.workspaces[wid]?.ownerId === actor),
}))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async (_e: unknown, _s: string, o: { body?: unknown } = {}) =>
    new Response(JSON.stringify(o.body ?? {}), { status: 500 }),
  ),
}))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (coll: string) => ({
      ...(query(coll) as object),
      doc: (id: string) => {
        const s = snap(coll, id)
        return { get: async () => snap(coll, id), delete: s.ref.delete, update: s.ref.update }
      },
    }),
  }),
}))

import { POST as listRoute } from '@/app/api/internal/workspace/[workspaceId]/list-media/route'
import { POST as deleteRoute } from '@/app/api/internal/workspace/[workspaceId]/delete-media/route'
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth'
import { resetMediaLibraryScanCache } from '@/lib/media/library'

const params = (workspaceId: string) => ({ params: Promise.resolve({ workspaceId }) })
const call = (kind: 'list' | 'delete', workspaceId: string, body: unknown) =>
  (kind === 'list' ? listRoute : deleteRoute)(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    { json: async () => body } as any,
    params(workspaceId),
  )
const json = async (res: Response) => ({ status: res.status, body: (await res.json()) as Doc })

beforeEach(() => {
  store = decode(structuredClone(fixture.store)) as typeof store
  log = {}
  resetMediaLibraryScanCache()
})

afterAll(() => {
  if (RECORD) writeFileSync(FIXTURE_PATH, JSON.stringify(fixture, null, 2) + '\n')
})

describe('media library contract fixture (the MCP tool calls)', () => {
  it.each(fixture.cases.map((c) => [c.name, c] as const))('%s', async (_name, c) => {
    const answer = await json(await call(c.kind, c.workspaceId, { actorId: fixture.actorId, ...c.request }))
    expect(log).toEqual(c.writes)
    if (RECORD) {
      c.route = answer
      return
    }
    expect(answer).toEqual(c.route)
  })

  it('answers the items and cursor the Python path listed, before signing', () => {
    const unsign = (url: unknown) => String(url).replace(/[?&]sig=test$/, '')
    for (const c of fixture.cases.filter((x) => x.kind === 'list')) {
      const expected = c.expected as { media: Doc[]; nextCursor: unknown }
      const route = c.route!.body as { items: Doc[]; nextCursor: unknown }
      expect(route.items.map((i) => ({ ...i, url: unsign(i.url) }))).toEqual(
        expected.media.map((i) => ({ ...i, url: unsign(i.url) })),
      )
      expect(route.nextCursor).toEqual(expected.nextCursor)
    }
  })
})

describe('list-media and delete-media routes', () => {
  it('refuse a caller without the agent identity', async () => {
    ;(verifyGoogleOidcRequest as jest.Mock).mockResolvedValue(false)
    expect((await call('list', 'ws-1', { actorId: 'user-1', limit: 30 })).status).toBe(401)
    expect((await call('delete', 'ws-1', { actorId: 'user-1', mediaId: 'm03' })).status).toBe(401)
    ;(verifyGoogleOidcRequest as jest.Mock).mockResolvedValue(true)
  })

  it('refuse an actor who is not a member', async () => {
    expect((await call('list', 'ws-2', { actorId: 'user-1', limit: 30 })).status).toBe(403)
    expect((await call('delete', 'ws-2', { actorId: 'user-1', mediaId: 'x01' })).status).toBe(403)
    expect(log).toEqual({})
  })

  it.each([
    [{ limit: 30 }],
    [{ actorId: 'user-1' }],
    [{ actorId: 'user-1', limit: 0 }],
    [{ actorId: 'user-1', limit: 101 }],
    [{ actorId: 'user-1', limit: 30, type: 3 }],
  ])('list-media refuses %j', async (body) => {
    expect(await json(await call('list', 'ws-1', body))).toMatchObject({ status: 400, body: { error: 'invalid_arguments' } })
  })

  it('scans for files with no uploadedAt once per workspace, until it finds none', async () => {
    await call('list', 'ws-1', { actorId: 'user-1', limit: 30 })
    expect(Object.keys(log.media ?? {}).sort()).toEqual(['m05', 'm08'])
    log = {}
    // Backfilled: the second listing orders them and finds nothing to scan for.
    const second = await json(await call('list', 'ws-1', { actorId: 'user-1', limit: 30 }))
    expect(log).toEqual({})
    expect((second.body.items as Doc[]).map((i) => i.id)).toContain('m05')
  })
})
