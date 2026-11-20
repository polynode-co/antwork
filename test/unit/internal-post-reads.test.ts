/**
 * `src/lib/posts/agent-post-reads.ts` behind the internal `list-posts` and
 * `post-read` routes: MCP `list_posts` and `get_post` once
 * `POST_READS_VIA_NEXT` is on.
 *
 * `test/fixtures/post-reads-contract.json` holds a store and the tool calls,
 * with what the agent sends the route for each (`request`). `route` is this
 * route's answer, written here with `POST_READS_CONTRACT_WRITE=1`; the pytest
 * (`agent-service/tests/mcp/test_post_reads_via_next.py`) records `expected`,
 * the tool result through the old Python path on the same store, and requires
 * the tool fed `route` to give exactly that.
 */

import { readFileSync, writeFileSync } from 'fs'
import { join } from 'path'

type Doc = Record<string, unknown>
interface Case {
  name: string
  kind: 'list' | 'get'
  workspaceId: string
  args: Doc
  request: Doc
  expected?: Doc
  route?: { status: number; body: Doc }
}

const FIXTURE_PATH = join(process.cwd(), 'test/fixtures/post-reads-contract.json')
const fixture = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as {
  now: string
  actorId: string
  workspaces: Record<string, { ownerId: string }>
  store: Record<string, Record<string, Doc>>
  cases: Case[]
}
const RECORD = process.env.POST_READS_CONTRACT_WRITE === '1'

class FakeTs {
  constructor(readonly iso: string) {}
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

const decode = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(decode)
  if (value && typeof value === 'object') {
    const o = value as Doc
    if (Object.keys(o).length === 1 && typeof o.__ts === 'string') return new FakeTs(o.__ts)
    return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, decode(v)]))
  }
  return value
}

/** Firestore's order across types, as far as these docs go: timestamps before strings. */
const rank = (v: unknown): [number, number | string] =>
  v instanceof FakeTs ? [0, v.toMillis() * 1e6 + (v.nanoseconds % 1e6)] : [1, String(v)]
const cmp = (a: unknown, b: unknown) => {
  const [ra, va] = rank(a)
  const [rb, vb] = rank(b)
  return ra - rb || (va < vb ? -1 : va > vb ? 1 : 0)
}

let store: Record<string, Record<string, Doc>>

const orderings: string[] = []

function query(
  coll: string,
  filters: Array<[string, unknown]> = [],
  ordered?: string,
  limit?: number,
  after?: string,
  dir: 'asc' | 'desc' = 'desc',
): unknown {
  return {
    where: (f: string, op: string, v: unknown) => {
      if (op !== '==') throw new Error(`op ${op}`)
      return query(coll, [...filters, [f, v]], ordered, limit, after, dir)
    },
    orderBy: (f: string, d: string) => {
      if (d !== 'desc' && d !== 'asc') throw new Error(`dir ${d}`)
      orderings.push(`${f} ${d}`)
      return query(coll, filters, f, limit, after, d)
    },
    limit: (n: number) => query(coll, filters, ordered, n, after, dir),
    startAfter: (snap: { id: string }) => query(coll, filters, ordered, limit, snap.id, dir),
    get: async () => {
      let ids = Object.keys(store[coll])
        .sort()
        .filter((id) => filters.every(([f, v]) => store[coll][id][f] === v))
      if (ordered) {
        ids = ids.filter((id) => store[coll][id][ordered] !== undefined)
        // Firestore resumes after the cursor document's own place in the order.
        const sorted = [...ids, ...(after && !ids.includes(after) ? [after] : [])]
        const sign = dir === 'desc' ? -1 : 1
        sorted.sort((a, b) => sign * (cmp(store[coll][a][ordered], store[coll][b][ordered]) || (a < b ? -1 : 1)))
        ids = after ? sorted.slice(sorted.indexOf(after) + 1).filter((id) => ids.includes(id)) : sorted
      }
      if (limit !== undefined) ids = ids.slice(0, limit)
      return { docs: ids.map((id) => ({ id, data: () => store[coll][id] })) }
    },
  }
}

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
      doc: (id: string) => ({
        get: async () => ({ id, exists: id in store[coll], data: () => store[coll][id] }),
      }),
    }),
  }),
}))

import { POST as listRoute } from '@/app/api/internal/workspace/[workspaceId]/list-posts/route'
import { POST as readRoute } from '@/app/api/internal/workspace/[workspaceId]/post-read/route'
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth'
import { summarizePlatformMetrics } from '@/lib/posts/agent-post-reads'

const call = (kind: 'list' | 'get', workspaceId: string, body: unknown) =>
  (kind === 'list' ? listRoute : readRoute)(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    { json: async () => body } as any,
    { params: Promise.resolve({ workspaceId }) },
  )
const json = async (res: Response) => ({ status: res.status, body: (await res.json()) as Doc })

beforeAll(() => jest.spyOn(Date, 'now').mockReturnValue(Date.parse(fixture.now)))
afterAll(() => {
  jest.restoreAllMocks()
  if (RECORD) writeFileSync(FIXTURE_PATH, JSON.stringify(fixture, null, 2) + '\n')
})
beforeEach(() => {
  store = decode(structuredClone(fixture.store)) as typeof store
})

describe('post reads contract fixture (the MCP tool calls)', () => {
  it.each(fixture.cases.map((c) => [c.name, c] as const))('%s', async (_name, c) => {
    const answer = await json(await call(c.kind, c.workspaceId, { actorId: fixture.actorId, ...c.request }))
    if (RECORD) {
      c.route = answer
      return
    }
    expect(answer).toEqual(c.route)
  })

  it('answers the posts the Python path listed, before signing', () => {
    if (RECORD) return
    const unsign = (p: Doc) => ({ ...p, mediaUrls: (p.mediaUrls as string[]).map((u) => u.replace(/[?&]sig=test$/, '')) })
    for (const c of fixture.cases.filter((x) => x.kind === 'list' && x.route?.status === 200 && !x.args.group_by_day)) {
      expect((c.route!.body.posts as Doc[]).map(unsign)).toEqual((c.expected!.posts as Doc[]).map(unsign))
    }
  })
})

describe('list-posts and post-read routes', () => {
  it('refuse a caller without the agent identity', async () => {
    ;(verifyGoogleOidcRequest as jest.Mock).mockResolvedValue(false)
    expect((await call('list', 'ws-1', { actorId: 'user-1', limit: 5 })).status).toBe(401)
    expect((await call('get', 'ws-1', { actorId: 'user-1', postId: 'p01' })).status).toBe(401)
    ;(verifyGoogleOidcRequest as jest.Mock).mockResolvedValue(true)
  })

  it('refuse an actor who is not a member', async () => {
    expect((await call('list', 'ws-2', { actorId: 'user-1', limit: 5 })).status).toBe(403)
    expect((await call('get', 'ws-2', { actorId: 'user-1', postId: 'q01' })).status).toBe(403)
  })

  it.each([[{ actorId: 'user-1' }], [{ actorId: 'user-1', limit: 51 }], [{ actorId: 'user-1', limit: 5, query: 3 }], [{ limit: 5 }]])(
    'list-posts refuses %j',
    async (body) => {
      expect((await json(await call('list', 'ws-1', body))).body).toMatchObject({ error: 'invalid_arguments' })
    },
  )

  // "does the queue extend beyond the first 50": nextCursor walks the rest.
  it.each([[{}], [{ status: 'scheduled' }], [{ platform: 'linkedin' }]])('pages %j to the end, every post once', async (filters) => {
    const whole = (await json(await call('list', 'ws-1', { actorId: 'user-1', limit: 50, ...filters }))).body
    expect(whole.hasMore).toBe(false)
    const seen: string[] = []
    let cursor: unknown = undefined
    for (let pages = 0; pages < 20; pages++) {
      const page = (await json(await call('list', 'ws-1', { actorId: 'user-1', limit: 2, ...filters, cursor }))).body
      seen.push(...(page.posts as Doc[]).map((p) => p.id as string))
      expect(page.hasMore).toBe(page.nextCursor !== null)
      if (!page.hasMore) break
      cursor = page.nextCursor
    }
    expect([...seen].sort()).toEqual((whole.posts as Doc[]).map((p) => p.id as string).sort())
    expect(new Set(seen).size).toBe(seen.length)
  })

  it('pages scheduled posts soonest first, so page one is what goes out next', async () => {
    orderings.length = 0
    await call('list', 'ws-1', { actorId: 'user-1', limit: 2, status: 'scheduled' })
    expect(orderings).toContain('scheduledFor asc')
    orderings.length = 0
    await call('list', 'ws-1', { actorId: 'user-1', limit: 2, status: 'draft' })
    expect(orderings).toContain('scheduledFor desc')
  })

  it('refuses a cursor it did not issue, or one from another workspace', async () => {
    for (const cursor of ['garbage', Buffer.from('p:q01').toString('base64url')]) {
      const answer = await json(await call('list', 'ws-1', { actorId: 'user-1', limit: 5, cursor }))
      expect(answer).toMatchObject({ status: 400, body: { error: 'invalid_cursor' } })
    }
  })

  // 2026-11: list_posts(query="QA test") with 1-7 matches said hasMore with a
  // nextCursor, because the cursor came from the 200-post scan window, not the matches.
  const filler = (n: number, match: (i: number) => boolean = () => false) => {
    for (let i = 0; i < n; i++) {
      const ts = new FakeTs(new Date(Date.parse('2026-01-01T00:00:00Z') + i * 3_600_000).toISOString())
      store.posts[`f${String(i).padStart(4, '0')}`] = {
        workspaceId: 'ws-1',
        status: 'published',
        platform: 'x',
        accountId: 'acc-x',
        content: { text: match(i) ? `QA test number ${i}` : `filler ${i}` },
        scheduledFor: ts,
        createdAt: ts,
      }
    }
  }
  const list = async (body: Doc) => (await json(await call('list', 'ws-1', { actorId: 'user-1', ...body }))).body

  it.each([1, 2, 3, 7])('a keyword with %i matches among 600 posts says hasMore: false', async (matches) => {
    const at = new Set(Array.from({ length: matches }, (_, k) => 37 + k * 71))
    filler(600, (i) => at.has(i))
    const page = await list({ limit: 50, query: 'QA test' })
    expect(page).toMatchObject({ totalCount: matches, hasMore: false, nextCursor: null })
    expect(page.searchIncomplete).toBeUndefined()
  })

  it('a keyword page is filled across scan batches, and hasMore means another match exists', async () => {
    filler(600, (i) => i % 50 === 0) // 12 matches, spread past the first 200 rows
    const first = await list({ limit: 10, query: 'qa TEST' })
    expect(first).toMatchObject({ totalCount: 10, hasMore: true })
    const second = await list({ limit: 10, query: 'qa TEST', cursor: first.nextCursor })
    expect(second).toMatchObject({ totalCount: 2, hasMore: false, nextCursor: null })
    const ids = [...(first.posts as Doc[]), ...(second.posts as Doc[])].map((p) => p.id)
    expect(new Set(ids).size).toBe(12)
    // Exactly `limit` matches: no phantom next page.
    expect(await list({ limit: 12, query: 'qa test' })).toMatchObject({ totalCount: 12, hasMore: false, nextCursor: null })
  })

  it('stops after the scan cap and says the rest is unsearched, not that more matches exist', async () => {
    filler(1500, (i) => i === 3) // the oldest posts; read last
    const first = await list({ limit: 50, query: 'QA test' })
    expect(first).toMatchObject({ totalCount: 0, hasMore: true, searchIncomplete: true })
    const rest = await list({ limit: 50, query: 'QA test', cursor: first.nextCursor })
    expect(rest).toMatchObject({ totalCount: 1, hasMore: false, nextCursor: null })
  })
})

describe('summarizePlatformMetrics', () => {
  it('reads only the bound platform, and nulls what was never reported', () => {
    const [summary, per] = summarizePlatformMetrics(
      { linkedin: { metrics: { likes: 3, impressions: true } }, x: { metrics: { likes: 100 } } },
      'linkedin',
    )
    expect(summary).toEqual({ likes: 3, comments: null, shares: null, impressions: null })
    expect(Object.keys(per)).toEqual(['linkedin'])
  })

  it('treats a withheld Instagram field as unavailable, not 0', () => {
    const [summary] = summarizePlatformMetrics(
      { instagram: { metrics: { likes: 2, impressions: 0 }, degradedFields: ['impressions'] } },
      'instagram',
    )
    expect(summary).toEqual({
      likes: 2,
      comments: null,
      shares: null,
      impressions: null,
      unavailableFields: { impressions: 'awaiting_platform_permission' },
    })
  })
})
