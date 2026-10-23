/**
 * `GET /api/v1/posts` and `DELETE /api/v1/posts/{id}`.
 *
 * The list route is the recovery path: without it the only way to reach a post
 * is an id the create call returned once, so a caller who lost a response has
 * nothing. The delete route is what makes the API able to undo itself — until
 * now something scheduled through the API could only be stopped from the web
 * app.
 *
 * The cursor is the part worth testing rather than reasoning about. Fan-out
 * writes N posts in one loop, so two posts sharing a `createdAt` millisecond
 * is the normal case, not the rare one — and a cursor on the timestamp alone
 * would either skip one or repeat it forever.
 */

import { GET } from '@/app/api/v1/posts/route'
import { DELETE } from '@/app/api/v1/posts/[postId]/route'
import { authenticateApiV1 } from '@/lib/api-v1/authenticate'
import { deletePostWithCascade } from '@/lib/posts/delete-post'

jest.mock('@/lib/api-v1/authenticate', () => ({ authenticateApiV1: jest.fn() }))
jest.mock('@/lib/posts/delete-post', () => ({ deletePostWithCascade: jest.fn() }))
jest.mock('@/lib/posts/create-posts', () => ({
  ...jest.requireActual('@/lib/posts/create-posts'),
  createPosts: jest.fn(),
  resolveTargets: jest.fn(),
}))
jest.mock('@/lib/api-v1/idempotency', () => ({
  ...jest.requireActual('@/lib/api-v1/idempotency'),
  beginIdempotent: jest.fn(),
  completeIdempotent: jest.fn(),
  releaseIdempotent: jest.fn(),
}))

/** Rows the fake query returns, and what the query was asked for. */
let rows: Array<{ id: string; data: Record<string, unknown> }>
let docs: Record<string, Record<string, unknown> | undefined>
let recorded: { wheres: unknown[][]; orders: unknown[][]; startAfter?: unknown[]; limit?: number }

jest.mock('firebase-admin/firestore', () => ({ FieldPath: { documentId: () => '__name__' }, Timestamp: { fromMillis: (m: number) => ({ __millis: m }), fromDate: (d: Date) => ({ toDate: () => d, toMillis: () => d.getTime() }), now: () => ({ toDate: () => new Date() }), } }))
jest.mock('@/lib/workspace-access', () => ({
  workspaceBillingOwner: jest.fn(async (_workspaceId: string, actorId: string) => actorId),
  // Access is workspace membership: user-1 belongs to ws-1, nothing else.
  isWorkspaceMember: jest.fn(async (uid?: string, wid?: string) => uid === 'user-1' && ['ws-1'].includes(String(wid))),
}))
jest.mock('@/lib/firebase-admin', () => {
  const makeQuery = () => {
    const q: Record<string, unknown> = {}
    q.where = (...a: unknown[]) => { recorded.wheres.push(a); return q }
    q.orderBy = (...a: unknown[]) => { recorded.orders.push(a); return q }
    q.startAfter = (...a: unknown[]) => { recorded.startAfter = a; return q }
    q.limit = (n: number) => { recorded.limit = n; return q }
    q.get = async () => ({
      docs: rows.slice(0, recorded.limit ?? rows.length).map(r => ({
        id: r.id,
        data: () => r.data,
        get: (f: string) => r.data[f],
      })),
    })
    return q
  }
  const adminDb = {
    collection: () => ({
      doc: (id: string) => ({
        get: async () => ({ exists: !!docs[id], data: () => docs[id] }),
      }),
      where: (...a: unknown[]) => {
        const q = makeQuery() as { where: (...x: unknown[]) => unknown }
        return q.where(...a)
      },
    }),
  }
  return {
    getAdminDb: () => adminDb,
    adminDb,
  }
})

const auth = authenticateApiV1 as jest.Mock
const cascade = deletePostWithCascade as jest.Mock

const RATE = {
  allowed: true, limit: 10000, remaining: 9999,
  resetAt: new Date('2026-09-24T00:00:00Z'), retryAfterSeconds: 0, scope: 'ok' as const,
}
const PRINCIPAL = { keyId: 'k1', ownerId: 'user-1', scopes: ['read', 'write'], environment: 'live' }

const ts = (iso: string) => ({ toDate: () => new Date(iso), toMillis: () => new Date(iso).getTime() })

const postRow = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  data: {
    ownerId: 'user-1', workspaceId: 'ws-1', accountId: 'acc-li', platform: 'linkedin',
    status: 'scheduled', content: { text: `post ${id}` },
    createdAt: ts('2026-09-22T10:00:00Z'), updatedAt: ts('2026-09-22T10:00:00Z'),
    ...over,
  },
})

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const get = (qs = '') => GET({ url: `https://antwork.io/api/v1/posts${qs}`, headers: new Headers() } as any)
const del = (id: string, qs = '') =>
  DELETE(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    { url: `https://antwork.io/api/v1/posts/${id}${qs}`, headers: new Headers() } as any,
    { params: Promise.resolve({ postId: id }) },
  )

beforeEach(() => {
  jest.clearAllMocks()
  rows = []
  docs = {}
  recorded = { wheres: [], orders: [] }
  auth.mockResolvedValue({ ok: true, principal: PRINCIPAL, rateLimit: RATE })
  cascade.mockResolvedValue({ postId: 'p1', softDeleted: false, platformDeletionQueuedFor: [] })
})

describe('listing', () => {
  it('returns the caller\'s posts, newest first, in the public shape', async () => {
    rows = [postRow('p1'), postRow('p2')]

    const res = await get()
    const json = await res.json()

    expect(json.object).toBe('list')
    expect(json.posts.map((p: { id: string }) => p.id)).toEqual(['p1', 'p2'])
    expect(json.posts[0].object).toBe('post')
    expect(recorded.wheres[0]).toEqual(['ownerId', '==', 'user-1'])
    expect(recorded.orders[0]).toEqual(['createdAt', 'desc'])
  })

  it('scopes to the key owner and never to a workspace alone', async () => {
    await get()
    // The one filter that must always be present. A listing scoped only by
    // workspace would return another account's posts to whoever guessed the id.
    expect(recorded.wheres.some(w => w[0] === 'ownerId')).toBe(true)
  })

  it('only lists posts whose createdAt is a real Timestamp', async () => {
    // Posts with a non-Timestamp `createdAt` sort ahead
    // of every real one (Firestore orders by type first), so a new post was
    // missing from page 1 and a cursor ending on one of them emptied page 2.
    // A range filter matches only its own type, which is the whole fix.
    await get()
    expect(recorded.wheres).toContainEqual(['createdAt', '>', { __millis: 0 }])
  })

  it('keeps the Timestamp filter when a status filter is added', async () => {
    await get('?status=draft')
    expect(recorded.wheres).toContainEqual(['createdAt', '>', { __millis: 0 }])
    expect(recorded.wheres).toContainEqual(['status', '==', 'draft'])
  })

  it('hides soft-deleted posts', async () => {
    rows = [postRow('p1'), postRow('p2', { deletedAt: ts('2026-09-22T11:00:00Z') })]

    const json = await (await get()).json()
    expect(json.posts.map((p: { id: string }) => p.id)).toEqual(['p1'])
  })

  it('filters by status through an indexed query, not in memory', async () => {
    rows = [postRow('p1', { status: 'published' })]

    await get('?status=published')
    expect(recorded.wheres).toContainEqual(['status', '==', 'published'])
  })

  it('refuses a status that is not one of the four', async () => {
    const json = await (await get('?status=pending')).json()
    expect(json.error.code).toBe('invalid_status')
    expect(json.error.param).toBe('status')
  })

  it('carries the rate limit headers like every other route', async () => {
    const res = await get()
    expect(res.headers.get('X-RateLimit-Remaining')).toBe('9999')
  })
})

describe('pagination', () => {
  it('asks for one more row than requested, to know if there is a next page', async () => {
    rows = Array.from({ length: 5 }, (_, i) => postRow(`p${i}`))
    await get('?limit=2')
    expect(recorded.limit).toBe(3)
  })

  it('returns a cursor only when more rows exist', async () => {
    rows = [postRow('p1'), postRow('p2'), postRow('p3')]

    const withMore = await (await get('?limit=2')).json()
    expect(withMore.posts).toHaveLength(2)
    expect(withMore.nextCursor).toEqual(expect.any(String))

    rows = [postRow('p1')]
    recorded = { wheres: [], orders: [] }
    const noMore = await (await get('?limit=2')).json()
    expect(noMore.nextCursor).toBeNull()
  })

  it('carries the document id in the cursor, not just the timestamp', async () => {
    // Fan-out writes N posts in one loop, so a shared createdAt millisecond is
    // the normal case. A timestamp-only cursor skips or repeats.
    const same = ts('2026-09-22T10:00:00Z')
    rows = [postRow('p1', { createdAt: same }), postRow('p2', { createdAt: same }), postRow('p3', { createdAt: same })]

    const json = await (await get('?limit=2')).json()
    const decoded = Buffer.from(json.nextCursor, 'base64url').toString('utf8')

    expect(decoded).toBe(`${new Date('2026-09-22T10:00:00Z').getTime()}:p2`)
  })

  it('resumes after both the timestamp and the id', async () => {
    rows = [postRow('p3')]
    const cursor = Buffer.from(`1790071200000:p2`).toString('base64url')

    await get(`?cursor=${cursor}`)
    expect(recorded.startAfter).toEqual([{ __millis: 1790071200000 }, 'p2'])
  })

  it('declares one orderBy per cursor value', async () => {
    // Firestore rejects `startAfter(a, b)` against a single declared orderBy
    // with "Too many cursor values specified" — it appends `__name__` for
    // ordering but not for cursor arity. This shipped and 500'd on page two of
    // the first real pagination walk, because a mocked Firestore records the
    // arguments happily and enforces nothing.
    //
    // So assert the invariant the real thing enforces, which a mock can.
    rows = [postRow('p1')]
    const cursor = Buffer.from(`1790071200000:p0`).toString('base64url')

    await get(`?cursor=${cursor}`)

    expect(recorded.startAfter).toHaveLength(recorded.orders.length)
  })

  it('orders the document id in the same direction as createdAt', async () => {
    // A composite index carries `__name__` in the direction of its last field.
    // Ordering them differently needs an index that does not exist.
    await get()
    expect(recorded.orders).toHaveLength(2)
    expect(recorded.orders[0][1]).toBe('desc')
    expect(recorded.orders[1][1]).toBe('desc')
  })

  it('refuses a cursor it did not issue', async () => {
    const json = await (await get('?cursor=not-a-cursor')).json()
    expect(json.error.code).toBe('invalid_cursor')
  })

  it('refuses a limit outside the range', async () => {
    for (const bad of ['0', '101', 'abc', '2.5']) {
      const json = await (await get(`?limit=${bad}`)).json()
      expect(json.error.code).toBe('invalid_limit')
    }
  })
})

describe('deleting', () => {
  beforeEach(() => {
    docs.p1 = { ownerId: 'user-1', workspaceId: 'ws-1', status: 'scheduled' }
  })

  it('cancels through the shared cascade rather than a second implementation', async () => {
    const res = await del('p1')
    const json = await res.json()

    expect(res.status).toBe(200)
    expect(json.object).toBe('post_deleted')
    expect(cascade).toHaveBeenCalledWith('p1', {
      userId: 'user-1',
      deleteFromPlatforms: false,
    })
  })

  it('leaves the live post on the platform unless explicitly asked', async () => {
    // Irreversible and visible to other people, so it is opt-in. Removing a
    // post from Antwork and deleting it from LinkedIn are different intentions.
    await del('p1')
    expect(cascade.mock.calls[0][1].deleteFromPlatforms).toBe(false)

    await del('p1', '?deleteFromPlatform=true')
    expect(cascade.mock.calls[1][1].deleteFromPlatforms).toBe(true)
  })

  it('404s on another owner\'s post rather than 403', async () => {
    docs.p2 = { ownerId: 'someone-else', workspaceId: 'ws-2', status: 'scheduled' }

    const res = await del('p2')
    expect(res.status).toBe(404)
    expect(cascade).not.toHaveBeenCalled()
  })

  it('404s on an already soft-deleted post', async () => {
    docs.p3 = { ownerId: 'user-1', status: 'published', deletedAt: ts('2026-09-22T11:00:00Z') }

    expect((await del('p3')).status).toBe(404)
    expect(cascade).not.toHaveBeenCalled()
  })

  it('reports the soft-delete so a caller knows the post survives for analytics', async () => {
    cascade.mockResolvedValue({ postId: 'p1', softDeleted: true, platformDeletionQueuedFor: ['linkedin'] })

    const json = await (await del('p1', '?deleteFromPlatform=true')).json()
    expect(json.softDeleted).toBe(true)
    expect(json.platformDeletionQueuedFor).toEqual(['linkedin'])
  })

  it('needs the write scope', async () => {
    await del('p1')
    expect(auth.mock.calls[0][1]).toEqual({ scope: 'write' })
  })
})
