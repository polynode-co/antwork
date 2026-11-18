/**
 * A2: `GET /api/v1/analytics/performance`, `GET /api/v1/media`,
 * `DELETE /api/v1/media/{id}`, and the shared library under them.
 *
 * What matters most: another owner's workspace, account or file is a 404,
 * a file still attached to a post is never deleted through the API (MCP's
 * `delete_media` rule), and the web route's own delete keeps its old answers.
 */
import { GET as performanceRoute } from '@/app/api/v1/analytics/performance/route'
import { GET as listMediaRoute } from '@/app/api/v1/media/route'
import { DELETE as deleteMediaRoute } from '@/app/api/v1/media/[mediaId]/route'
import { authenticateApiV1 } from '@/lib/api-v1/authenticate'
import { buildWorkspacePerformance } from '@/lib/metrics/performance'
import { deleteMedia } from '@/lib/media/library'
import { encodeListCursor } from '@/lib/posts/list-posts'

jest.mock('@/lib/api-v1/authenticate', () => ({ authenticateApiV1: jest.fn() }))
jest.mock('@/lib/metrics/performance', () => ({
  ...jest.requireActual('@/lib/metrics/performance'),
  buildWorkspacePerformance: jest.fn(),
}))
jest.mock('@/lib/metrics/engagement-history', () => ({
  ...jest.requireActual('@/lib/metrics/engagement-history'),
  workspaceEngagementHistory: jest.fn(async () => ({ followers: { rows: [{ accountId: 'a1', platform: 'linkedin' }, { accountId: 'a2', platform: 'x' }] } })),
  workspaceFollowerHistory: jest.fn(async () => ({
    rows: [
      { date: '2026-10-17', accountId: 'a1', accountName: 'Acme', platform: 'linkedin', followers: 100 },
      { date: '2026-10-23', accountId: 'a1', accountName: 'Acme', platform: 'linkedin', followers: 112 },
      { date: '2026-10-23', accountId: 'a2', accountName: 'Acme X', platform: 'x', followers: 50 },
    ],
  })),
}))
jest.mock('@/lib/metrics/performance-findings', () => ({ buildPerformanceFindings: jest.fn(async () => ({ timezone: 'UTC' })) }))
jest.mock('@/lib/metrics/readback-gap', () => ({ loadReadbackGaps: jest.fn(async () => []) }))

type Row = { id: string; data: Record<string, unknown> }
let docs: Record<string, Record<string, Record<string, unknown>>>
let queryRows: Record<string, Row[] | Error>
let deleted: string[]
let queries: Array<{ collection: string; wheres: unknown[][]; orders: unknown[][]; startAfter?: unknown[]; limit?: number }>

jest.mock('firebase-admin/firestore', () => ({
  FieldPath: { documentId: () => '__name__' },
  Timestamp: { fromMillis: (m: number) => ({ __millis: m }), fromDate: (d: Date) => ({ __millis: d.getTime() }) },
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
    q.get = async () => {
      const rows = queryRows[collection] ?? []
      if (rows instanceof Error) throw rows
      return {
        docs: rows.slice(0, rec.limit ?? Infinity).map((r) => ({ id: r.id, data: () => r.data, get: (f: string) => r.data[f] })),
      }
    }
    return q
  }
  const adminDb = {
    collection: (name: string) => ({
      ...(makeQuery(name) as Record<string, unknown>),
      doc: (id: string) => ({
        get: async () => ({ exists: !!docs[name]?.[id], data: () => docs[name]?.[id] }),
        delete: async () => {
          deleted.push(`${name}/${id}`)
          delete docs[name]?.[id]
        },
      }),
    }),
  }
  return { getAdminDb: () => adminDb, adminDb }
})

const auth = authenticateApiV1 as jest.Mock
const perf = buildWorkspacePerformance as jest.Mock
const RATE = {
  allowed: true, limit: 10000, remaining: 9999,
  resetAt: new Date('2026-10-23T00:00:00Z'), retryAfterSeconds: 0, scope: 'ok' as const,
}
const ts = (iso: string) => ({ toDate: () => new Date(iso), toMillis: () => new Date(iso).getTime() })
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const req = (url: string) => ({ url: `https://antwork.io/api/v1${url}`, headers: new Headers() }) as any
const json = async (res: Response) => ({ status: res.status, body: await res.json() })
const del = (id: string) => deleteMediaRoute(req(`/media/${id}`), { params: Promise.resolve({ mediaId: id }) })

const MEDIA_URL = 'https://firebasestorage.googleapis.com/v0/b/x/o/ws-1%2Fa.mp4?alt=media'

beforeEach(() => {
  jest.clearAllMocks()
  docs = {
    workspaces: {
      'ws-1': { ownerId: 'user-1', name: 'Mine' },
      'ws-other': { ownerId: 'user-2', name: 'Theirs' },
    },
    social_accounts: {
      'acc-li': { ownerId: 'user-1', workspaceId: 'ws-1', platform: 'linkedin' },
      'acc-other': { ownerId: 'user-2', workspaceId: 'ws-other', platform: 'x' },
    },
    media: {
      m1: { workspaceId: 'ws-1', url: MEDIA_URL, name: 'a.mp4', type: 'video' },
      mOther: { workspaceId: 'ws-other', url: 'x', name: 'theirs.png', type: 'image' },
    },
  }
  queryRows = { workspaces: [{ id: 'ws-1', data: docs.workspaces['ws-1'] }] }
  deleted = []
  queries = []
  auth.mockResolvedValue({ ok: true, principal: { keyId: 'k1', ownerId: 'user-1', scopes: ['read', 'media'] }, rateLimit: RATE })
  perf.mockResolvedValue({ window: { from: 'a', to: 'b' }, accounts: [], platforms: [], rows: [], rowCount: 0, degradedRows: 0 })
})

describe('authentication and scopes', () => {
  const routes: Array<[string, () => Promise<Response>, string]> = [
    ['performance', () => performanceRoute(req('/analytics/performance')), 'read'],
    ['list media', () => listMediaRoute(req('/media')), 'read'],
    ['delete media', () => del('m1'), 'media'],
  ]
  it.each(routes)('%s answers what authentication refused (401)', async (_, call) => {
    auth.mockResolvedValue({ ok: false, response: new Response('{}', { status: 401 }) })
    expect((await call()).status).toBe(401)
  })
  it.each(routes)('%s asks for the documented scope (403 comes from authenticateApiV1)', async (_, call, scope) => {
    await call()
    expect(auth.mock.calls[0][1]).toEqual({ scope })
  })
  it.each(routes)('%s carries the rate-limit headers', async (_, call) => {
    expect((await call()).headers.get('X-RateLimit-Remaining')).toBe('9999')
  })
})

describe('GET /api/v1/analytics/performance', () => {
  it('builds the report for the only workspace, with the window and filters', async () => {
    const { status, body } = await json(await performanceRoute(req('/analytics/performance?days=7&platform=linkedin&compare=true')))
    expect(status).toBe(200)
    expect(body).toMatchObject({ object: 'performance', workspaceId: 'ws-1', rowCount: 0 })
    const [workspaceId, query] = perf.mock.calls[0]
    expect(workspaceId).toBe('ws-1')
    expect(query).toMatchObject({ platform: 'linkedin', compare: true, limit: 200 })
    expect((query.to.getTime() - query.from.getTime()) / 864e5).toBeLessThan(7)
  })

  it("carries MCP get_performance's coverage: the scope, per-platform counts and notThroughAntwork for the accounts in view", async () => {
    const { loadReadbackGaps } = jest.requireMock('@/lib/metrics/readback-gap')
    const gap = { accountId: 'a1', platform: 'linkedin', posts: 3, atLeast: false, readAt: '2026-10-22T10:00:00.000Z' }
    loadReadbackGaps.mockResolvedValueOnce([gap])
    const rows = [{ postId: 'p1', platform: 'linkedin', accountId: 'a1', publishedAt: '2026-10-20T09:00:00.000Z', metrics: { impressions: { state: 'measured', value: 9 } } }]
    perf.mockResolvedValue({
      window: { from: '2026-10-17T00:00:00.000Z', to: '2026-10-23T12:00:00.000Z' },
      accounts: [{ id: 'a1', platform: 'linkedin' }, { id: 'a2', platform: 'x' }],
      platforms: [],
      rows,
      rowCount: 1,
      degradedRows: 0,
    })
    const { status, body } = await json(await performanceRoute(req('/analytics/performance?days=7&platform=linkedin')))
    expect(status).toBe(200)
    expect(loadReadbackGaps).toHaveBeenCalledWith([{ id: 'a1', platform: 'linkedin' }], rows, { from: '2026-10-17T00:00:00.000Z', to: '2026-10-23T12:00:00.000Z' })
    expect(body.coverage).toMatchObject({
      scope: 'published_through_antwork',
      from: '2026-10-17T00:00:00.000Z',
      platforms: [{ platform: 'linkedin', posts: 1, impressionsMeasured: 1, impressionsNotMeasured: 0 }],
      notThroughAntwork: [gap],
    })
    // The note names this answer's fields, not the MCP tool's.
    expect(body.coverage.note).toContain('platform-posts:fetch')
    expect(body.coverage.note).not.toContain('fetch_platform_posts')
  })

  it('leaves notThroughAntwork out when nothing is known', async () => {
    const { body } = await json(await performanceRoute(req('/analytics/performance')))
    expect(body.coverage.scope).toBe('published_through_antwork')
    expect(body.coverage).not.toHaveProperty('notThroughAntwork')
  })

  it('adds the findings MCP get_performance returns, with the previous window', async () => {
    const { buildPerformanceFindings } = jest.requireMock('@/lib/metrics/performance-findings')
    const { status, body } = await json(await performanceRoute(req('/analytics/performance?days=7&platform=linkedin&findings=true')))
    expect(status).toBe(200)
    expect(body.findings).toEqual({ timezone: 'UTC' })
    expect(perf.mock.calls[0][1]).toMatchObject({ compare: true })
    expect(buildPerformanceFindings.mock.calls[0][0].followerRows).toEqual([{ accountId: 'a1', platform: 'linkedin' }])
  })

  it('format=table answers the compact table: flat post rows and followers per account in view', async () => {
    const { workspaceEngagementHistory } = jest.requireMock('@/lib/metrics/engagement-history')
    const { buildPerformanceFindings } = jest.requireMock('@/lib/metrics/performance-findings')
    perf.mockResolvedValue({
      window: { from: 'a', to: 'b' },
      accounts: [{ id: 'a1', platform: 'linkedin', name: 'Acme', handle: 'acme', isActive: true, postCount: 1 }],
      platforms: [],
      rows: [{
        postId: 'p1', platform: 'linkedin', text: 'hi', publishedAt: '2026-10-20T09:00:00.000Z', accountId: 'a1',
        url: 'https://linkedin.com/feed/update/1',
        metrics: { likes: { state: 'measured', value: 4 }, saves: { state: 'unsupported' } },
        engagement: 4, rate: null, degraded: [],
      }],
      rowCount: 1,
      degradedRows: 0,
    })
    const { status, body } = await json(await performanceRoute(req('/analytics/performance?days=7&platform=linkedin&format=table&findings=true')))
    expect(status).toBe(200)
    expect(body).toMatchObject({ object: 'performance_table', workspaceId: 'ws-1', format: 'table', rowCount: 1 })
    expect(body.rows).toEqual([{
      postId: 'p1', account: 'Acme', platform: 'linkedin', publishedAt: '2026-10-20T09:00:00.000Z',
      url: 'https://linkedin.com/feed/update/1', likes: 4, comments: null, shares: null, impressions: null,
      reach: null, saves: null, clicks: null,
    }])
    expect(body.followers).toEqual([
      { accountId: 'a1', account: 'Acme', platform: 'linkedin', followers: 112, change: 12, from: '2026-10-17', to: '2026-10-23' },
    ])
    // The report without `compare`, and no findings or per-day table.
    expect(perf.mock.calls[0][1].compare).toBeUndefined()
    expect(workspaceEngagementHistory).not.toHaveBeenCalled()
    expect(buildPerformanceFindings).not.toHaveBeenCalled()
  })

  it('refuses an unknown format', async () => {
    const { status, body } = await json(await performanceRoute(req('/analytics/performance?format=csv')))
    expect(status).toBe(400)
    expect(body.error).toMatchObject({ code: 'invalid_filter', param: 'format' })
  })

  it('leaves findings out unless asked', async () => {
    const { body } = await json(await performanceRoute(req('/analytics/performance?days=7')))
    expect(body.findings).toBeUndefined()
  })

  it('answers 404 for someone else\'s workspace', async () => {
    const { status, body } = await json(await performanceRoute(req('/analytics/performance?workspaceId=ws-other')))
    expect(status).toBe(404)
    expect(body.error.code).toBe('workspace_not_found')
    expect(perf).not.toHaveBeenCalled()
  })

  it('asks for workspaceId when there are several', async () => {
    queryRows.workspaces = [{ id: 'ws-1', data: { ownerId: 'user-1' } }, { id: 'ws-2', data: { ownerId: 'user-1' } }]
    const { status, body } = await json(await performanceRoute(req('/analytics/performance')))
    expect(status).toBe(400)
    expect(body.error.code).toBe('workspace_required')
  })

  it('answers 404 for an account filter that is not the owner\'s', async () => {
    const { status, body } = await json(await performanceRoute(req('/analytics/performance?accountId=acc-other')))
    expect(status).toBe(404)
    expect(body.error.code).toBe('account_not_found')
  })

  it.each([
    ['?days=0', 'days'],
    ['?days=9999', 'days'],
    ['?from=2026-10-10&to=2026-10-01', 'from'],
    ['?from=2020-01-01&to=2026-01-01', 'from'],
  ])('refuses %s with invalid_filter', async (qs, param) => {
    const { status, body } = await json(await performanceRoute(req(`/analytics/performance${qs}`)))
    expect(status).toBe(400)
    expect(body.error).toMatchObject({ code: 'invalid_filter', param })
  })

  it('refuses a limit out of range', async () => {
    expect((await json(await performanceRoute(req('/analytics/performance?limit=501')))).body.error.code).toBe('invalid_limit')
  })
})

describe('GET /api/v1/analytics/performance?postId | campaignId (where a post did best)', () => {
  const version = (id: string, platform: string, metrics: Record<string, number>, over: Record<string, unknown> = {}) => ({
    id,
    data: {
      workspaceId: 'ws-1',
      accountId: `acc-${platform}`,
      platform,
      campaignId: 'camp-1',
      status: 'published',
      publishedAt: '2026-11-10T10:00:00.000Z',
      content: { text: 'clip' },
      platformMetrics: { [platform]: { metrics, fetchedAt: '2026-11-11T00:00:00.000Z', basis: { impressions: 'views' } } },
      ...over,
    },
  })

  beforeEach(() => {
    const rows = [
      version('yt', 'youtube', { likes: 40, comments: 2, impressions: 1000 }),
      version('tt', 'tiktok', { likes: 10, comments: 1, shares: 400, impressions: 800 }),
      version('gone', 'instagram', { likes: 900 }, { deletedAt: ts('2026-11-12T00:00:00.000Z') }),
      version('theirs', 'x', { likes: 900 }, { workspaceId: 'ws-other' }),
    ]
    queryRows.posts = rows
    queryRows.social_accounts = [
      { id: 'acc-youtube', data: { workspaceId: 'ws-1', platform: 'youtube' } },
      { id: 'acc-tiktok', data: { workspaceId: 'ws-1', platform: 'tiktok' } },
    ]
    docs.posts = Object.fromEntries(rows.map((r) => [r.id, r.data]))
    docs.posts.solo = { workspaceId: 'ws-1', platform: 'youtube', status: 'published' }
  })

  it('ranks the versions of the post, leaving out deleted ones and other workspaces\' posts', async () => {
    const { status, body } = await json(await performanceRoute(req('/analytics/performance?postId=tt')))
    expect(status).toBe(200)
    expect(body).toMatchObject({ object: 'version_comparison', workspaceId: 'ws-1', postId: 'tt', campaignId: 'camp-1' })
    expect(body.versions.versionCount).toBe(2)
    expect(body.versions.comparedOn).toEqual(['likes', 'comments'])
    expect(body.versions.winner).toMatchObject({ postId: 'yt', platform: 'youtube', score: 42 })
    expect(body.versions.ratio).toBe(3.8)
    // The version query is by campaignId; the workspace is checked on each doc.
    expect(queries.filter((q) => q.collection === 'posts' && q.wheres.length).map((q) => q.wheres)).toEqual([[['campaignId', '==', 'camp-1']]])
    expect(perf).not.toHaveBeenCalled()
  })

  it('answers the same by campaignId', async () => {
    const { status, body } = await json(await performanceRoute(req('/analytics/performance?campaignId=camp-1')))
    expect(status).toBe(200)
    expect(body.versions.winner.platform).toBe('youtube')
  })

  it('says a post on one account has no versions to compare', async () => {
    const { status, body } = await json(await performanceRoute(req('/analytics/performance?postId=solo')))
    expect(status).toBe(200)
    expect(body).toMatchObject({ campaignId: null, versions: null })
    expect(body.message).toMatch(/one account/)
  })

  it("is a 404 for another workspace's post or an unknown campaign", async () => {
    expect((await json(await performanceRoute(req('/analytics/performance?postId=theirs')))).body.error.code).toBe('post_not_found')
    queryRows.posts = []
    const { status, body } = await json(await performanceRoute(req('/analytics/performance?campaignId=nope')))
    expect(status).toBe(404)
    expect(body.error).toMatchObject({ code: 'post_not_found', param: 'campaignId' })
  })
})

describe('GET /api/v1/media', () => {
  const row = (id: string, at: string, over: Record<string, unknown> = {}): Row => ({
    id,
    data: { workspaceId: 'ws-1', url: `u/${id}`, name: id, type: 'image', size: 10, uploadedAt: ts(at), uploadedBy: 'user-1', ...over },
  })

  it('pages the library newest first, in the public shape', async () => {
    queryRows.media = [row('a', '2026-10-03T00:00:00Z', { durationSeconds: 12 }), row('b', '2026-10-02T00:00:00Z'), row('c', '2026-10-01T00:00:00Z')]
    const { status, body } = await json(await listMediaRoute(req('/media?limit=2')))
    expect(status).toBe(200)
    expect(body.media).toHaveLength(2)
    expect(body.media[0]).toEqual({
      object: 'media', id: 'a', workspaceId: 'ws-1', url: 'u/a', name: 'a', type: 'image', size: 10,
      durationSec: 12, uploadedAt: '2026-10-03T00:00:00.000Z',
    })
    expect(JSON.stringify(body)).not.toContain('uploadedBy')
    expect(body.nextCursor).toBe(encodeListCursor(Date.parse('2026-10-02T00:00:00Z'), 'b'))
    const q = queries.filter((x) => x.collection === 'media' && x.wheres.length).at(-1)!
    expect(q.wheres).toEqual([['workspaceId', '==', 'ws-1']])
    expect(q.orders[0]).toEqual(['uploadedAt', 'desc'])

    await listMediaRoute(req(`/media?limit=2&cursor=${body.nextCursor}`))
    expect(queries.filter((x) => x.collection === 'media' && x.wheres.length).at(-1)!.startAfter).toEqual([
      { __millis: Date.parse('2026-10-02T00:00:00Z') },
      'b',
    ])
  })

  it('filters by type through the (workspaceId, type, uploadedAt) index, pdf meaning document', async () => {
    await listMediaRoute(req('/media?type=pdf'))
    expect(queries.filter((x) => x.collection === 'media' && x.wheres.length).at(-1)!.wheres).toContainEqual(['type', '==', 'document'])
  })

  it.each([
    ['?type=gif', 'invalid_filter'],
    ['?limit=0', 'invalid_limit'],
    ['?cursor=bm9wZQ', 'invalid_cursor'],
  ])('refuses %s', async (qs, code) => {
    const { status, body } = await json(await listMediaRoute(req(`/media${qs}`)))
    expect(status).toBe(400)
    expect(body.error.code).toBe(code)
  })

  it('answers 404 for someone else\'s workspace', async () => {
    const { status } = await json(await listMediaRoute(req('/media?workspaceId=ws-other')))
    expect(status).toBe(404)
  })
})

describe('DELETE /api/v1/media/{id}', () => {
  it('deletes an unused file', async () => {
    queryRows.posts = []
    const { status, body } = await json(await del('m1'))
    expect(status).toBe(200)
    expect(body).toEqual({ object: 'media_deleted', id: 'm1', deleted: true })
    expect(deleted).toEqual(['media/m1'])
  })

  it('refuses a file a post still uses, matched on the storage path, and lists the posts', async () => {
    queryRows.posts = [
      { id: 'p1', data: { workspaceId: 'ws-1', status: 'scheduled', scheduledFor: ts('2026-11-01T09:00:00Z'), content: { mediaUrls: [`${MEDIA_URL}&token=abc`] } } },
      { id: 'p2', data: { workspaceId: 'ws-1', status: 'draft', content: { mediaUrls: ['other'] } } },
    ]
    const { status, body } = await json(await del('m1'))
    expect(status).toBe(409)
    expect(body.error.code).toBe('media_in_use')
    expect(body.usedInPosts).toEqual([{ id: 'p1', status: 'scheduled', scheduledFor: '2026-11-01T09:00:00.000Z' }])
    expect(deleted).toEqual([])
  })

  it('deletes when the in-use lookup fails, as the Python original does', async () => {
    queryRows.posts = new Error('firestore down')
    expect((await del('m1')).status).toBe(200)
    expect(deleted).toEqual(['media/m1'])
  })

  it('answers 404, not 403, for a file in someone else\'s workspace', async () => {
    const { status, body } = await json(await del('mOther'))
    expect(status).toBe(404)
    expect(body.error.code).toBe('media_not_found')
    expect(deleted).toEqual([])
  })

  it('answers 404 for a file that does not exist', async () => {
    expect((await del('nope')).status).toBe(404)
  })
})

describe('the library behind the web route', () => {
  it('keeps the web answers: another workspace is told apart, and no in-use check runs', async () => {
    queryRows.posts = [{ id: 'p1', data: { workspaceId: 'ws-1', content: { mediaUrls: [MEDIA_URL] } } }]
    expect(await deleteMedia('ws-1', 'mOther', { refuseInUse: false })).toEqual({ status: 'other_workspace' })
    expect(await deleteMedia('ws-1', 'nope', { refuseInUse: false })).toEqual({ status: 'not_found' })
    expect(await deleteMedia('ws-1', 'm1', { refuseInUse: false })).toEqual({ status: 'deleted', mediaId: 'm1' })
  })
})
