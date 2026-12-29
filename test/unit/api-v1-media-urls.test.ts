/**
 * `POST /api/v1/media {urls: [...]}`: MCP `add_media(urls=[...])` on the REST
 * API (`ingestUrlList`, src/lib/api-v1/ingest-urls.ts). `ingestUrl` is
 * mocked (`internal-media-ingest.test.ts` owns it); what is pinned here is
 * the agent's behaviour, link for link: order and dedupe, the bound of 10,
 * the per-key URL limit counted per link and given back for a stored file,
 * the 24-hour reuse answering a limited key, a 401/403 host not asked again,
 * and the set attached only when every link stored a file.
 */

import { POST } from '@/app/api/v1/media/route'
import { authenticateApiV1 } from '@/lib/api-v1/authenticate'
import { resolveWorkspace } from '@/lib/api-v1/workspace'
import { findRecentIngest, ingestUrl } from '@/lib/media/ingest-url'
import { attachMedia } from '@/lib/posts/attach-media'
import { __resetRateLimitForTests, rateLimit } from '@/lib/rate-limit'
import { URL_INGEST_PER_WINDOW, URL_INGEST_WINDOW_MS } from '@/lib/api-v1/constants'
import { DOCUMENTED_ERROR_CODES } from '@/lib/api-v1/documented-codes'

jest.mock('@/lib/api-v1/authenticate', () => ({ authenticateApiV1: jest.fn() }))
jest.mock('@/lib/api-v1/workspace', () => ({ resolveWorkspace: jest.fn() }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/media/ingest-url', () => ({ ingestUrl: jest.fn(), findRecentIngest: jest.fn(async () => null) }))
jest.mock('@/lib/media/storage-limit', () => ({ checkMediaStorage: jest.fn(async () => ({ ok: true })) }))
jest.mock('@/lib/posts/attach-media', () => ({ attachMedia: jest.fn() }))
jest.mock('@/lib/api-v1/idempotency', () => ({
  withIdempotency: jest.fn(
    async (_req: unknown, _owner: string, _body: unknown, headers: Record<string, string>, run: () => Promise<{ status: number; body: unknown }>) => {
      const answer = await run()
      return Response.json(answer.body, { status: answer.status, headers })
    },
  ),
}))

let posts: Record<string, Record<string, unknown>>
let media: Record<string, Record<string, unknown>>
jest.mock('@/lib/workspace-access', () => ({
  workspaceBillingOwner: jest.fn(async (_workspaceId: string, actorId: string) => actorId),
  isWorkspaceMember: jest.fn(async (uid?: string, wid?: string) => uid === 'user-1' && String(wid) === 'ws-1'),
}))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => ({
      doc: (id: string) => ({
        get: async () => {
          const data = name === 'posts' ? posts[id] : media[id]
          return { id, exists: !!data, data: () => data, ref: {} }
        },
      }),
    }),
  }),
}))

const auth = authenticateApiV1 as jest.Mock
const ingest = ingestUrl as jest.Mock
const recent = findRecentIngest as jest.Mock
const attach = attachMedia as jest.Mock

const RATE = {
  allowed: true, limit: 10000, remaining: 9999,
  resetAt: new Date('2026-11-09T00:00:00Z'), retryAfterSeconds: 0, scope: 'ok' as const,
}
const stored = (n: number) => `https://firebasestorage.googleapis.com/v0/b/bkt/o/workspaces%2Fws-1%2Fmedia%2Fslide-${n}.png?alt=media`
const ingested = (n: number) => ({ mediaId: `m${n}`, url: stored(n), type: 'image', mimeType: 'image/png', size: 100 * n, durationSeconds: null })
/** `https://cdn.example.com/<n>.png` stores slide n. */
const slideOf = (url: string) => Number(/\/(\d+)\.png$/.exec(url)?.[1])

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const post = (body: unknown) => POST({ json: async () => body, headers: new Headers() } as any)
const json = async (res: Response) => ({ status: res.status, body: await res.json() })

beforeEach(() => {
  jest.clearAllMocks()
  __resetRateLimitForTests()
  posts = { p1: { workspaceId: 'ws-1' } }
  media = {}
  for (let n = 1; n <= 12; n++) media[`m${n}`] = { workspaceId: 'ws-1', url: stored(n), name: `slide-${n}.png`, type: 'image', size: 100 * n }
  auth.mockResolvedValue({ ok: true, principal: { keyId: 'k1', ownerId: 'user-1', scopes: ['media'] }, rateLimit: RATE })
  ;(resolveWorkspace as jest.Mock).mockResolvedValue({ ok: true, workspaceId: 'ws-1' })
  ingest.mockImplementation(async ({ sourceUrl }: { sourceUrl: string }) => ({ ok: true, media: ingested(slideOf(sourceUrl)), reused: false }))
  attach.mockResolvedValue({ ok: true, attached: ['p1'], notAttached: [], publishBlockers: {} })
})

const links = (...n: number[]) => n.map((i) => `https://cdn.example.com/${i}.png`)

describe('POST /api/v1/media {urls}', () => {
  it('asks for `media`, fetches each link in order (trimmed, deduplicated) and answers 201 with every file', async () => {
    const { status, body } = await json(await post({ urls: [' https://cdn.example.com/1.png ', ...links(2, 1, 3)] }))
    expect(auth).toHaveBeenCalledWith(expect.anything(), { scope: 'media' })
    expect(status).toBe(201)
    expect(ingest.mock.calls.map((c) => c[0].sourceUrl)).toEqual(links(1, 2, 3))
    expect(ingest).toHaveBeenCalledWith({ workspaceId: 'ws-1', userId: 'user-1', sourceUrl: links(1)[0], savedVia: 'api' })
    expect(body.object).toBe('media_batch')
    expect(body.media.map((m: { id: string }) => m.id)).toEqual(['m1', 'm2', 'm3'])
    expect(body.results[0]).toMatchObject({ sourceUrl: links(1)[0], status: 'stored', reused: false, media: { object: 'media', id: 'm1', url: stored(1) } })
    expect(attach).not.toHaveBeenCalled()
  })

  it('appends the whole set, in order, to the posts named', async () => {
    const { status, body } = await json(await post({ urls: links(1, 2), attachToPostIds: ['p1'] }))
    expect(status).toBe(201)
    expect(attach).toHaveBeenCalledWith({ postIds: ['p1'], urls: [stored(1), stored(2)], mode: 'append', actorId: 'user-1', workspaceId: 'ws-1' })
    expect(body).toMatchObject({ attached: ['p1'], notAttached: [] })
  })

  it('attaches nothing when one link fails: the first failure leads, every link is in results', async () => {
    ingest.mockImplementation(async ({ sourceUrl }: { sourceUrl: string }) =>
      slideOf(sourceUrl) === 2 ? { ok: false, failure: { code: 'not_a_file' } } : { ok: true, media: ingested(slideOf(sourceUrl)), reused: false },
    )
    const { status, body } = await json(await post({ urls: links(1, 2, 3), attachToPostIds: ['p1'] }))
    expect(status).toBe(400)
    expect(body.error).toMatchObject({ type: 'invalid_request_error', code: 'not_a_file', param: 'urls' })
    expect(body).toMatchObject({ object: 'media_batch', failedCount: 1, storedMediaIds: ['m1', 'm3'], attached: [] })
    expect(body.notAttached).toEqual([expect.objectContaining({ postId: 'p1', reason: 'incomplete_media_set' })])
    expect(body.results.map((r: { status: string }) => r.status)).toEqual(['stored', 'failed', 'stored'])
    expect(body.results[1]).toMatchObject({ code: 'not_a_file', message: expect.any(String) })
    expect(body.results[1]).not.toHaveProperty('httpStatus')
    expect(attach).not.toHaveBeenCalled()
  })

  it("answers a plan refusal with that link's 402", async () => {
    ingest.mockResolvedValueOnce({ ok: false, failure: { code: 'storage_limit_reached', refusal: { message: 'Full.' } } })
    const { status, body } = await json(await post({ urls: links(1, 2) }))
    expect(status).toBe(402)
    expect(body.error.code).toBe('storage_limit_reached')
  })

  it('does not ask a host that answered 401/403 for its other links, but still reuses one stored in the last 24 hours', async () => {
    ingest.mockImplementation(async ({ sourceUrl }: { sourceUrl: string }) =>
      sourceUrl.includes('blocked.example')
        ? { ok: false, failure: { code: 'remote_http_error', status: 403 } }
        : { ok: true, media: ingested(slideOf(sourceUrl)), reused: false },
    )
    recent.mockImplementation(async (_ws: string, url: string) => (url.endsWith('/3.png') ? ingested(3) : null))
    const urls = ['https://blocked.example/1.png', 'https://blocked.example/2.png', 'https://blocked.example/3.png', ...links(4)]
    const { status, body } = await json(await post({ urls }))
    expect(status).toBe(400)
    expect(ingest.mock.calls.map((c) => c[0].sourceUrl)).toEqual([urls[0], urls[3]])
    expect(body.results[0]).toMatchObject({ status: 'failed', code: 'remote_http_error', remoteStatus: 403 })
    expect(body.results[1]).toMatchObject({ status: 'failed', code: 'remote_http_error', skipped: true, remoteStatus: 403 })
    expect(body.results[2]).toMatchObject({ status: 'stored', reused: true, media: { id: 'm3' } })
    expect(body.results[3]).toMatchObject({ status: 'stored' })
    expect(body.failedCount).toBe(2)
  })

  it('counts only links that store nothing against the per-key URL limit', async () => {
    // Stored links give their slot back, so 10 of them leave the whole budget.
    await post({ urls: links(1, 2, 3, 4, 5, 6, 7, 8, 9, 10) })
    const next = rateLimit('api-v1-url-ingest:k1', URL_INGEST_PER_WINDOW, URL_INGEST_WINDOW_MS)
    expect(next.remaining).toBe(URL_INGEST_PER_WINDOW - 1)
  })

  it('a key out of URL fetches gets the files it stored in the last 24 hours, and url_ingest_rate_limited for the rest', async () => {
    for (let i = 0; i < URL_INGEST_PER_WINDOW; i++) rateLimit('api-v1-url-ingest:k1', URL_INGEST_PER_WINDOW, URL_INGEST_WINDOW_MS)
    recent.mockImplementation(async (_ws: string, url: string) => (url.endsWith('/1.png') ? ingested(1) : null))
    const { status, body } = await json(await post({ urls: links(1, 2) }))
    expect(ingest).not.toHaveBeenCalled()
    expect(status).toBe(429)
    expect(body.error).toMatchObject({ type: 'rate_limit_error', code: 'url_ingest_rate_limited' })
    expect(body.results[0]).toMatchObject({ status: 'stored', reused: true })
    expect(body.results[1]).toMatchObject({ status: 'failed', code: 'url_ingest_rate_limited' })
    expect(body.storedMediaIds).toEqual(['m1'])
  })

  it.each([
    ['urls not a list', { urls: 'https://x/a.png' }, 'urls'],
    ['an empty list', { urls: [] }, 'urls'],
    ['only blanks', { urls: [' ', ''] }, 'urls'],
    ['a non-string link', { urls: ['https://x/a.png', 3] }, 'urls'],
    ['more than 10 links', { urls: links(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11) }, 'urls'],
    ['urls beside url', { url: 'https://x/a.png', urls: links(1) }, 'urls'],
    ['urls beside upload', { urls: links(1), upload: { filename: 'a.png', mimeType: 'image/png', size: 1 } }, 'upload'],
  ])('refuses %s before fetching', async (_label, body, param) => {
    const res = await json(await post(body))
    expect(res.status).toBe(400)
    expect(res.body.error).toMatchObject({ code: 'invalid_body', param })
    expect(ingest).not.toHaveBeenCalled()
  })

  it("refuses a post that is not the caller's before fetching", async () => {
    const res = await json(await post({ urls: links(1), attachToPostIds: ['nope'] }))
    expect(res.status).toBe(404)
    expect(res.body.error).toMatchObject({ code: 'post_not_found', param: 'attachToPostIds' })
    expect(ingest).not.toHaveBeenCalled()
  })

  it('answers only documented codes', () => {
    for (const code of ['invalid_body', 'post_not_found', 'not_a_file', 'remote_http_error', 'storage_limit_reached', 'url_ingest_rate_limited']) {
      expect(DOCUMENTED_ERROR_CODES).toContain(code)
    }
  })
})
