/**
 * The A1 reads: `GET /api/v1/workspaces`, `GET /api/v1/platforms`,
 * `GET /api/v1/accounts/{id}`, and the filters on `GET /api/v1/posts`.
 *
 * Two properties carry most of the weight. Another owner's workspace, account
 * or campaign is never readable (404, or simply absent), and every filter
 * combination `listPosts` serves is one query a composite index in
 * `firestore.indexes.json` answers: the last test reads the file, so adding a
 * combination without its index fails here rather than in prd.
 */
import fs from 'fs'
import path from 'path'
import { GET as listWorkspacesRoute } from '@/app/api/v1/workspaces/route'
import { GET as listPlatformsRoute } from '@/app/api/v1/platforms/route'
import { GET as getAccountRoute } from '@/app/api/v1/accounts/[accountId]/route'
import { GET as listPostsRoute } from '@/app/api/v1/posts/route'
import { authenticateApiV1 } from '@/lib/api-v1/authenticate'
import { fetchBoards } from '@/lib/posts/draft-input'
import { encodeListCursor } from '@/lib/posts/list-posts'

jest.mock('@/lib/api-v1/authenticate', () => ({ authenticateApiV1: jest.fn() }))
jest.mock('@/lib/posts/draft-input', () => ({
  ...jest.requireActual('@/lib/posts/draft-input'),
  fetchBoards: jest.fn(),
}))

type Row = { id: string; data: Record<string, unknown> }
let docs: Record<string, Record<string, Record<string, unknown>>>
let queryRows: Record<string, Row[]>
let queries: Array<{ collection: string; wheres: unknown[][]; orders: unknown[][]; startAfter?: unknown[]; limit?: number }>

jest.mock('firebase-admin/firestore', () => ({
  FieldPath: { documentId: () => '__name__' },
  Timestamp: {
    fromMillis: (m: number) => ({ __millis: m }),
    fromDate: (d: Date) => ({ __millis: d.getTime() }),
    now: () => ({ toDate: () => new Date() }),
  },
}))
jest.mock('@/lib/workspace-access', () => ({
  workspaceBillingOwner: jest.fn(async (_workspaceId: string, actorId: string) => actorId),
  // Access is workspace membership: user-1 belongs to ws-1, nothing else.
  isWorkspaceMember: jest.fn(async (uid?: string, wid?: string) => uid === 'user-1' && ['ws-1'].includes(String(wid))),
}))
jest.mock('@/lib/firebase-admin', () => {
  const makeQuery = (collection: string) => {
    const rec = { collection, wheres: [] as unknown[][], orders: [] as unknown[][] } as (typeof queries)[number]
    queries.push(rec)
    const q: Record<string, unknown> = {}
    q.where = (...a: unknown[]) => (rec.wheres.push(a), q)
    q.orderBy = (...a: unknown[]) => (rec.orders.push(a), q)
    q.startAfter = (...a: unknown[]) => ((rec.startAfter = a), q)
    q.limit = (n: number) => ((rec.limit = n), q)
    q.get = async () => ({
      docs: (queryRows[collection] ?? []).slice(0, rec.limit ?? Infinity).map((r) => ({
        id: r.id,
        data: () => r.data,
        get: (f: string) => r.data[f],
      })),
    })
    return q
  }
  const adminDb = {
    collection: (name: string) => {
      const base = makeQuery(name) as Record<string, unknown>
      return {
        ...base,
        doc: (id: string) => ({
          get: async () => ({ exists: !!docs[name]?.[id], data: () => docs[name]?.[id] }),
        }),
      }
    },
  }
  return { getAdminDb: () => adminDb, adminDb }
})

const auth = authenticateApiV1 as jest.Mock
const boards = fetchBoards as jest.Mock
const RATE = {
  allowed: true, limit: 10000, remaining: 9999,
  resetAt: new Date('2026-10-23T00:00:00Z'), retryAfterSeconds: 0, scope: 'ok' as const,
}
const ts = (iso: string) => ({ toDate: () => new Date(iso), toMillis: () => new Date(iso).getTime() })

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const req = (url: string) => ({ url: `https://antwork.io/api/v1${url}`, headers: new Headers() }) as any
const json = async (res: Response) => ({ status: res.status, body: await res.json() })
const postsQuery = () => queries.filter((q) => q.collection === 'posts' && q.wheres.length > 0).at(-1)!

beforeEach(() => {
  jest.clearAllMocks()
  docs = {
    workspaces: {
      'ws-1': { ownerId: 'user-1', name: 'Mine', createdAt: ts('2026-01-01T00:00:00Z') },
      'ws-other': { ownerId: 'user-2', name: 'Theirs' },
    },
    social_accounts: {
      'acc-li': { ownerId: 'user-1', workspaceId: 'ws-1', platform: 'linkedin', accountName: 'Me', accessToken: 'secret' },
      'acc-pin': { ownerId: 'user-1', workspaceId: 'ws-1', platform: 'pinterest', accountName: 'Pins' },
      'acc-other': { ownerId: 'user-2', workspaceId: 'ws-other', platform: 'x', accountName: 'Them' },
    },
  }
  queryRows = {}
  queries = []
  auth.mockResolvedValue({ ok: true, principal: { keyId: 'k1', ownerId: 'user-1', scopes: ['read'] }, rateLimit: RATE })
})

describe('every A1 read goes through authentication', () => {
  const routes: Array<[string, () => Promise<Response>, string | undefined]> = [
    ['workspaces', () => listWorkspacesRoute(req('/workspaces')), 'read'],
    ['platforms', () => listPlatformsRoute(req('/platforms')), undefined],
    ['account', () => getAccountRoute(req('/accounts/acc-li'), { params: Promise.resolve({ accountId: 'acc-li' }) }), 'read'],
  ]

  it.each(routes)('%s answers whatever authentication refused with (401)', async (_, call) => {
    auth.mockResolvedValue({ ok: false, response: new Response(JSON.stringify({ error: { code: 'api_key_missing' } }), { status: 401 }) })
    const res = await call()
    expect(res.status).toBe(401)
  })

  it.each(routes)('%s asks for the scope its spec documents', async (_, call, scope) => {
    await call()
    expect(auth.mock.calls[0][1]).toEqual(scope ? { scope } : undefined)
  })

  it.each(routes)('%s carries the rate-limit headers', async (_, call) => {
    const res = await call()
    expect(res.headers.get('X-RateLimit-Remaining')).toBe('9999')
  })
})

describe('GET /api/v1/workspaces', () => {
  it('lists the owner\'s usable workspaces, oldest first, in the public shape', async () => {
    queryRows.workspaces = [
      { id: 'ws-2', data: { ownerId: 'user-1', name: 'Second', createdAt: ts('2026-02-01T00:00:00Z'), brandVersion: 3 } },
      { id: 'ws-1', data: { ownerId: 'user-1', name: 'First', website: 'https://a.io', createdAt: ts('2026-01-01T00:00:00Z'), settings: { defaultPostingSchedule: { timezone: 'Europe/Madrid' } } } },
      { id: 'ws-dead', data: { ownerId: 'user-1', name: 'Gone', isActive: false } },
    ]
    const { status, body } = await json(await listWorkspacesRoute(req('/workspaces')))
    expect(status).toBe(200)
    expect(body.object).toBe('list')
    expect(body.workspaces.map((w: { id: string }) => w.id)).toEqual(['ws-1', 'ws-2'])
    expect(body.workspaces[0]).toEqual({
      object: 'workspace', id: 'ws-1', name: 'First', website: 'https://a.io', logoUrl: null,
      timezone: 'Europe/Madrid', preferredTimes: [], tagOutboundLinks: false,
      brandVersion: 0, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: null,
    })
    // Every workspace the key's person belongs to, owned or invited into.
    expect(queries.find((q) => q.collection === 'workspaces')!.wheres[0]).toEqual(['members', 'array-contains', 'user-1'])
  })
})

describe('GET /api/v1/platforms', () => {
  it('describes every platform from the rules file', async () => {
    const { status, body } = await json(await listPlatformsRoute(req('/platforms')))
    expect(status).toBe(200)
    const x = body.platforms.find((p: { id: string }) => p.id === 'x')
    expect(x).toMatchObject({ object: 'platform', text: { limit: 280, counting: 'weighted', required: true } })
    expect(x.dailyPostCap).toEqual({ free: expect.any(Number), paid: expect.any(Number) })
    const pinterest = body.platforms.find((p: { id: string }) => p.id === 'pinterest')
    expect(pinterest.settings.map((f: { key: string }) => f.key)).toEqual(['pinTitle', 'link'])
    expect(body.platforms.find((p: { id: string }) => p.id === 'bluesky').text.counting).toBe('graphemes')
    expect(body.platforms.find((p: { id: string }) => p.id === 'discord').text.limit).toBe(2000)
    expect(body.platforms.find((p: { id: string }) => p.id === 'mastodon').text.counting).toBe('weighted')
    expect(body.platforms.find((p: { id: string }) => p.id === 'telegram').text.limit).toBe(4096)
    expect(body.platforms.find((p: { id: string }) => p.id === 'google_business').text.limit).toBe(1500)
    expect(body.platforms).toHaveLength(14)
  })
})

describe('GET /api/v1/accounts/{id}', () => {
  const get = (id: string) => getAccountRoute(req(`/accounts/${id}`), { params: Promise.resolve({ accountId: id }) })

  it('returns the account with its settings, never its tokens', async () => {
    const { status, body } = await json(await get('acc-li'))
    expect(status).toBe(200)
    expect(body).toMatchObject({ object: 'account', id: 'acc-li', platform: 'linkedin', settings: [{ key: 'firstComment', maxLength: 1250 }] })
    expect(JSON.stringify(body)).not.toContain('secret')
    expect(body.boards).toBeUndefined()
  })

  it('answers 404, not 403, for an account someone else owns', async () => {
    const { status, body } = await json(await get('acc-other'))
    expect(status).toBe(404)
    expect(body.error.code).toBe('account_not_found')
  })

  it('answers 404 for an account that does not exist', async () => {
    expect((await get('nope')).status).toBe(404)
  })

  it('lists a Pinterest account\'s boards through fetchBoards', async () => {
    boards.mockResolvedValue({ boards: [{ id: 'b1', name: 'Launches' }] })
    const { body } = await json(await get('acc-pin'))
    expect(body.boards).toEqual([{ id: 'b1', name: 'Launches' }])
    expect(body.settings.map((f: { key: string }) => f.key)).toEqual(['pinTitle', 'link'])
    expect(boards.mock.calls[0][1]).toMatchObject({ id: 'acc-pin' })
  })

  it('still answers when Pinterest refuses the lookup, and says why', async () => {
    boards.mockResolvedValue({ boards: null, boardsError: 'reconnect Pinterest', reconnect: true })
    const { status, body } = await json(await get('acc-pin'))
    expect(status).toBe(200)
    expect(body).toMatchObject({ boards: null, boardsError: 'reconnect Pinterest', reconnect: true })
  })
})

describe('GET /api/v1/posts filters', () => {
  const list = (qs: string) => listPostsRoute(req(`/posts${qs}`))
  const post = (id: string, over: Record<string, unknown> = {}): Row => ({
    id,
    data: {
      ownerId: 'user-1', workspaceId: 'ws-1', accountId: 'acc-li', platform: 'linkedin', status: 'draft',
      campaignId: 'c1', content: { text: id }, createdAt: ts('2026-10-01T00:00:00Z'), scheduledFor: ts('2026-11-01T00:00:00Z'),
      ...over,
    },
  })

  it('keeps the unfiltered list owner-wide and ordered by createdAt', async () => {
    await list('')
    expect(postsQuery().wheres[0]).toEqual(['ownerId', '==', 'user-1'])
    expect(postsQuery().orders[0]).toEqual(['createdAt', 'desc'])
  })

  it('lists one workspace by scheduledFor, with a date range', async () => {
    const res = await list('?workspaceId=ws-1&from=2026-11-01T00:00:00Z&to=2026-11-30T00:00:00Z')
    expect(res.status).toBe(200)
    const q = postsQuery()
    expect(q.wheres).toContainEqual(['workspaceId', '==', 'ws-1'])
    expect(q.wheres).toContainEqual(['scheduledFor', '>=', { __millis: Date.parse('2026-11-01T00:00:00Z') }])
    expect(q.wheres).toContainEqual(['scheduledFor', '<=', { __millis: Date.parse('2026-11-30T00:00:00Z') }])
    expect(q.orders[0]).toEqual(['scheduledFor', 'desc'])
  })

  it('answers 404 for a workspace filter naming someone else\'s workspace', async () => {
    const { status, body } = await json(await list('?workspaceId=ws-other'))
    expect(status).toBe(404)
    expect(body.error).toMatchObject({ code: 'workspace_not_found', param: 'workspaceId' })
    expect(queries.some((q) => q.collection === 'posts' && q.wheres.length)).toBe(false)
  })

  it('answers 404 for an account filter naming someone else\'s account', async () => {
    const { status, body } = await json(await list('?accountId=acc-other&status=draft'))
    expect(status).toBe(404)
    expect(body.error.code).toBe('account_not_found')
  })

  it('lists an account by status, scoped to the account\'s own workspace', async () => {
    await list('?accountId=acc-li&status=scheduled')
    const q = postsQuery()
    expect(q.wheres).toEqual(expect.arrayContaining([
      ['accountId', '==', 'acc-li'], ['status', '==', 'scheduled'], ['workspaceId', '==', 'ws-1'],
    ]))
  })

  it.each([
    ['?accountId=acc-li', 'status'],
    ['?from=2026-11-01T00:00:00Z', 'from'],
    ['?status=draft&to=2026-11-01T00:00:00Z', 'to'],
    ['?workspaceId=ws-1&from=2026-12-01T00:00:00Z&to=2026-11-01T00:00:00Z', 'from'],
    ['?workspaceId=ws-1&from=yesterday', 'from'],
  ])('refuses %s with invalid_filter on %s', async (qs, param) => {
    const { status, body } = await json(await list(qs))
    expect(status).toBe(400)
    expect(body.error).toMatchObject({ code: 'invalid_filter', param })
  })

  it('serves updatedSince owner-wide by status, ordered by updatedAt', async () => {
    const res = await list('?status=published&updatedSince=2026-11-03T10:00:00Z')
    expect(res.status).toBe(200)
    const q = postsQuery()
    expect(q.wheres).toEqual(expect.arrayContaining([
      ['status', '==', 'published'], ['ownerId', '==', 'user-1'],
      ['updatedAt', '>=', { __millis: Date.parse('2026-11-03T10:00:00Z') }],
    ]))
    expect(q.orders[0]).toEqual(['updatedAt', 'desc'])
  })

  it('serves updatedSince inside one workspace', async () => {
    await list('?status=failed&workspaceId=ws-1&updatedSince=2026-11-03T10:00:00Z')
    const q = postsQuery()
    expect(q.wheres).toContainEqual(['workspaceId', '==', 'ws-1'])
    expect(q.wheres).not.toContainEqual(['ownerId', '==', 'user-1'])
    expect(q.orders[0]).toEqual(['updatedAt', 'desc'])
  })

  it.each([
    ['?updatedSince=2026-11-03T10:00:00Z', 'status'],
    ['?status=published&updatedSince=soon', 'updatedSince'],
    ['?status=published&accountId=acc-li&updatedSince=2026-11-03T10:00:00Z', 'accountId'],
    ['?status=published&workspaceId=ws-1&from=2026-11-01T00:00:00Z&updatedSince=2026-11-03T10:00:00Z', 'from'],
  ])('refuses %s with invalid_filter on %s', async (qs, param) => {
    const { status, body } = await json(await list(qs))
    expect(status).toBe(400)
    expect(body.error).toMatchObject({ code: 'invalid_filter', param })
  })

  it('refuses an account filter in a different workspace filter', async () => {
    docs.workspaces['ws-2'] = { ownerId: 'user-1', name: 'Two' }
    const { body } = await json(await list('?workspaceId=ws-2&accountId=acc-li&status=draft'))
    expect(body.error).toMatchObject({ code: 'invalid_filter', param: 'accountId' })
  })

  it('reads a campaign whole, keeps only the owner\'s posts, and pages it in memory', async () => {
    queryRows.posts = [
      post('p1', { createdAt: ts('2026-10-01T00:00:01Z') }),
      post('p2', { createdAt: ts('2026-10-01T00:00:03Z') }),
      post('p3', { createdAt: ts('2026-10-01T00:00:02Z'), status: 'scheduled' }),
      post('theirs', { ownerId: 'user-2', workspaceId: 'ws-other', createdAt: ts('2026-10-01T00:00:09Z') }),
      post('gone', { deletedAt: ts('2026-10-02T00:00:00Z') }),
    ]
    const first = (await json(await list('?campaignId=c1&limit=2'))).body
    expect(first.posts.map((p: { id: string }) => p.id)).toEqual(['p2', 'p3'])
    expect(postsQuery().wheres).toEqual([['campaignId', '==', 'c1']])
    const second = (await json(await list(`?campaignId=c1&limit=2&cursor=${first.nextCursor}`))).body
    expect(second.posts.map((p: { id: string }) => p.id)).toEqual(['p1'])
    expect(second.nextCursor).toBeNull()

    const drafts = (await json(await list('?campaignId=c1&status=draft'))).body
    expect(drafts.posts.map((p: { id: string }) => p.id)).toEqual(['p2', 'p1'])
  })

  it('returns nothing for a campaign id that is someone else\'s', async () => {
    queryRows.posts = [post('theirs', { ownerId: 'user-2', workspaceId: 'ws-other' })]
    const { status, body } = await json(await list('?campaignId=c1'))
    expect(status).toBe(200)
    expect(body.posts).toEqual([])
  })

  it('pages an indexed list with a cursor on the order field', async () => {
    queryRows.posts = [post('p1'), post('p2'), post('p3')]
    const { body } = await json(await list('?workspaceId=ws-1&limit=2'))
    expect(body.nextCursor).toBe(encodeListCursor(Date.parse('2026-11-01T00:00:00Z'), 'p2'))
    await list(`?workspaceId=ws-1&limit=2&cursor=${body.nextCursor}`)
    expect(postsQuery().startAfter).toEqual([{ __millis: Date.parse('2026-11-01T00:00:00Z') }, 'p2'])
  })

  it('refuses a cursor it did not issue', async () => {
    const { body } = await json(await list('?workspaceId=ws-1&cursor=bm9wZQ'))
    expect(body.error.code).toBe('invalid_cursor')
  })

  describe('every served combination has its composite index', () => {
    const indexes = (
      JSON.parse(fs.readFileSync(path.join(__dirname, '../../firestore.indexes.json'), 'utf8')).indexes as Array<{
        collectionGroup: string
        queryScope: string
        fields: Array<{ fieldPath: string; order?: string }>
      }>
    ).filter((i) => i.collectionGroup === 'posts' && i.queryScope === 'COLLECTION')

    it.each([
      '',
      '?status=draft',
      '?workspaceId=ws-1',
      '?workspaceId=ws-1&status=published',
      '?workspaceId=ws-1&from=2026-11-01T00:00:00Z',
      '?workspaceId=ws-1&status=scheduled&to=2026-11-01T00:00:00Z',
      '?accountId=acc-li&status=draft',
      '?accountId=acc-li&status=draft&from=2026-11-01T00:00:00Z&to=2026-12-01T00:00:00Z',
    ])('%s', async (qs) => {
      await list(qs)
      const q = postsQuery()
      const equality = new Set(q.wheres.filter((w) => w[1] === '==').map((w) => w[0] as string))
      const [orderField, direction] = q.orders[0] as [string, string]
      const served = indexes.some((i) => {
        const last = i.fields[i.fields.length - 1]
        const eq = new Set(i.fields.slice(0, -1).map((f) => f.fieldPath))
        return (
          last.fieldPath === orderField &&
          last.order === (direction === 'desc' ? 'DESCENDING' : 'ASCENDING') &&
          eq.size === equality.size &&
          [...equality].every((f) => eq.has(f))
        )
      })
      expect(served).toBe(true)
    })
  })
})

describe('GET /api/v1/posts/{id} links', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { GET } = require('@/app/api/v1/posts/[postId]/route') as typeof import('@/app/api/v1/posts/[postId]/route')
  const get = (id: string) => GET(req(`/posts/${id}`), { params: Promise.resolve({ postId: id }) })

  it('carries editUrl and settingsUrl into the composer', async () => {
    docs.posts = { p1: { ownerId: 'user-1', workspaceId: 'ws-1', platform: 'linkedin', status: 'draft', content: { text: 'hi' } } }
    const { body } = await json(await get('p1'))
    expect(body.editUrl).toMatch(/\/workspace\/ws-1\/compose\?postId=p1$/)
    expect(body.settingsUrl).toMatch(/\/workspace\/ws-1\/compose\?postId=p1&focus=settings$/)
  })

  it('says what a draft still needs before it can publish', async () => {
    docs.posts = {
      p1: { ownerId: 'user-1', workspaceId: 'ws-1', platform: 'x', accountId: 'acc-x', status: 'draft', content: { text: 'a'.repeat(300) } },
    }
    const { body } = await json(await get('p1'))
    expect(body.readiness).toMatchObject({ characterCount: 300, characterLimit: 280, overLimit: true, publishBlocker: 'text_too_long' })
  })

  it('has no readiness once published', async () => {
    docs.posts = { p1: { ownerId: 'user-1', workspaceId: 'ws-1', platform: 'x', accountId: 'acc-x', status: 'published', content: { text: 'hi' } } }
    expect((await json(await get('p1'))).body.readiness).toBeNull()
  })

  it('still answers 404 for someone else\'s post', async () => {
    docs.posts = { p1: { ownerId: 'user-2', workspaceId: 'ws-other', status: 'draft' } }
    expect((await get('p1')).status).toBe(404)
  })
})
