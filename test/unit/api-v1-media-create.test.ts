/**
 * `POST /api/v1/media`, `{url}` and `{upload}`: the route's decisions. `ingestUrl` itself is
 * `internal-media-ingest.test.ts`'s (pinned to the agent's Python by the
 * shared fixture); here it is mocked.
 *
 * The key's `media` scope, the body checks, the workspace, attach targets
 * that are not the caller's refused before anything is fetched, the per-key
 * URL limit, each ingest failure in its code and status, the 201 with the
 * library item and the attach outcome, and the Idempotency-Key around the
 * fetch.
 */

import { POST } from '@/app/api/v1/media/route'
import { authenticateApiV1 } from '@/lib/api-v1/authenticate'
import { resolveWorkspace } from '@/lib/api-v1/workspace'
import { withIdempotency } from '@/lib/api-v1/idempotency'
import { ingestUrl } from '@/lib/media/ingest-url'
import { attachMedia } from '@/lib/posts/attach-media'
import { __resetRateLimitForTests } from '@/lib/rate-limit'
import { mintUploadTicket } from '@/lib/media/upload-ticket'
import { checkMediaStorage } from '@/lib/media/storage-limit'

jest.mock('@/lib/api-v1/authenticate', () => ({ authenticateApiV1: jest.fn() }))
jest.mock('@/lib/api-v1/workspace', () => ({ resolveWorkspace: jest.fn() }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/media/ingest-url', () => ({ ingestUrl: jest.fn() }))
jest.mock('@/lib/media/storage-limit', () => ({ checkMediaStorage: jest.fn(async () => ({ ok: true })) }))
jest.mock('@/lib/posts/attach-media', () => ({ attachMedia: jest.fn() }))
jest.mock('@/lib/media/upload-ticket', () => ({
  ...jest.requireActual('@/lib/media/upload-ticket'),
  mintUploadTicket: jest.fn(async (input: { postIds: string[] }) => ({
    ticketId: 'T'.repeat(43),
    uploadUrl: `https://api.antwork.io/uploads/${'T'.repeat(43)}`,
    expiresAt: new Date('2026-10-22T10:10:00Z'),
    postIds: input.postIds,
  })),
}))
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
  // Access is workspace membership: user-1 belongs to ws-1 and ws-2, nothing else.
  isWorkspaceMember: jest.fn(async (uid?: string, wid?: string) => uid === 'user-1' && ['ws-1', 'ws-2'].includes(String(wid))),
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
const attach = attachMedia as jest.Mock

const RATE = {
  allowed: true, limit: 10000, remaining: 9999,
  resetAt: new Date('2026-09-24T00:00:00Z'), retryAfterSeconds: 0, scope: 'ok' as const,
}
const STORED = 'https://firebasestorage.googleapis.com/v0/b/bkt/o/workspaces%2Fws-1%2Fmedia%2Fupload-1.png?alt=media&token=t'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const post = (body: unknown) => POST({ json: async () => body, headers: new Headers() } as any)

beforeEach(() => {
  jest.clearAllMocks()
  __resetRateLimitForTests()
  posts = { p1: { ownerId: 'user-1', workspaceId: 'ws-1' }, theirs: { ownerId: 'u2', workspaceId: 'ws-9' }, elsewhere: { ownerId: 'user-1', workspaceId: 'ws-2' } }
  media = { m1: { workspaceId: 'ws-1', url: STORED, name: 'launch.png', type: 'image', size: 2048, uploadedAt: new Date('2026-10-22T10:00:00Z') } }
  auth.mockResolvedValue({ ok: true, principal: { keyId: 'k1', ownerId: 'user-1', scopes: ['media'] }, rateLimit: RATE })
  ;(resolveWorkspace as jest.Mock).mockResolvedValue({ ok: true, workspaceId: 'ws-1' })
  ingest.mockResolvedValue({ ok: true, media: { mediaId: 'm1', url: STORED, type: 'image', mimeType: 'image/png', size: 2048, durationSeconds: null } })
  attach.mockResolvedValue({ ok: true, attached: ['p1'], notAttached: [], publishBlockers: {} })
})

describe('POST /api/v1/media {url}', () => {
  it('asks for `media`, stores the link and answers 201 with the library item', async () => {
    const res = await post({ url: ' https://cdn.example.com/launch.png ' })
    expect(auth).toHaveBeenCalledWith(expect.anything(), { scope: 'media' })
    expect(res.status).toBe(201)
    expect(res.headers.get('X-RateLimit-Limit')).toBe('10000')
    expect(ingest).toHaveBeenCalledWith({ workspaceId: 'ws-1', userId: 'user-1', sourceUrl: 'https://cdn.example.com/launch.png', savedVia: 'api' })
    expect(await res.json()).toEqual({
      object: 'media', id: 'm1', workspaceId: 'ws-1', url: STORED, name: 'launch.png', type: 'image', size: 2048, durationSec: null,
      uploadedAt: '2026-10-22T10:00:00.000Z',
    })
    expect(attach).not.toHaveBeenCalled()
    expect(withIdempotency).toHaveBeenCalledWith(
      expect.anything(), 'user-1', { action: 'media', url: ' https://cdn.example.com/launch.png ' }, expect.any(Object), expect.any(Function),
    )
  })

  it('appends to the posts named, as add_media does, and says where it went', async () => {
    const body = await (await post({ url: 'https://x.example/a.png', attachToPostIds: ['p1', 'p1'] })).json()
    expect(attach).toHaveBeenCalledWith({ postIds: ['p1'], urls: [STORED], mode: 'append', actorId: 'user-1', workspaceId: 'ws-1' })
    expect(body).toMatchObject({ attached: ['p1'], notAttached: [] })
  })

  it.each([
    ['no body', null, 'invalid_body', undefined],
    ['no url', {}, 'invalid_body', 'url'],
    ['a blank url', { url: ' ' }, 'invalid_body', 'url'],
    ['attach ids not a list', { url: 'https://x/a.png', attachToPostIds: 'p1' }, 'invalid_body', 'attachToPostIds'],
    ['too many attach ids', { url: 'https://x/a.png', attachToPostIds: Array.from({ length: 21 }, (_, i) => `p${i}`) }, 'invalid_body', 'attachToPostIds'],
  ])('refuses %s before fetching', async (_label, body, code, param) => {
    const res = await post(body)
    expect(res.status).toBe(400)
    expect((await res.json()).error).toEqual(expect.objectContaining({ code, ...(param ? { param } : {}) }))
    expect(ingest).not.toHaveBeenCalled()
  })

  it('answers a multipart upload with the way to send a local file', async () => {
    const form = new FormData()
    form.append('file', new Blob([new Uint8Array(512)], { type: 'image/png' }), 'photo.png')
    const req = new Request('https://antwork.io/api/v1/media', { method: 'POST', body: form })
    expect(req.headers.get('content-type')).toMatch(/^multipart\/form-data/)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await POST(req as any)
    expect(res.status).toBe(400)
    const { error } = await res.json()
    expect(error.code).toBe('invalid_body')
    for (const part of ['`upload`', '{"upload"', '{"url"', '{"urls"', 'multipart/form-data', 'PUT', '`uploadUrl`', 'https://antwork.io/openapi.json']) {
      expect(error.message).toContain(part)
    }
    expect(ingest).not.toHaveBeenCalled()
    expect(mintUploadTicket).not.toHaveBeenCalled()
  })

  it("refuses a post that is not the caller's, or not in the workspace, before fetching", async () => {
    for (const id of ['theirs', 'elsewhere', 'nope']) {
      const res = await post({ url: 'https://x/a.png', attachToPostIds: [id] })
      expect(res.status).toBe(404)
      expect((await res.json()).error).toMatchObject({ code: 'post_not_found', param: 'attachToPostIds' })
    }
    expect(ingest).not.toHaveBeenCalled()
  })

  it('answers the workspace refusal', async () => {
    ;(resolveWorkspace as jest.Mock).mockResolvedValueOnce({ ok: false, code: 'workspace_required', message: 'pick one' })
    expect((await (await post({ url: 'https://x/a.png' })).json()).error.code).toBe('workspace_required')
  })

  // A flat count stops a legitimate bulk import of videos, while a scan
  // through us is all failures. Only fetches that store nothing count.
  it('never counts a link that stored a file', async () => {
    for (let i = 0; i < 30; i++) expect((await post({ url: `https://x/${i}.png` })).status).toBe(201)
  })

  it('limits failed URL ingests per key: 20 per 10 minutes, then 429 with Retry-After', async () => {
    ingest.mockResolvedValue({ ok: false, failure: { code: 'remote_http_error', status: 404 } })
    for (let i = 0; i < 20; i++) expect((await post({ url: `https://x/${i}.png` })).status).toBe(400)
    const res = await post({ url: 'https://x/21.png' })
    expect(res.status).toBe(429)
    expect(res.headers.get('Retry-After')).toMatch(/^\d+$/)
    expect((await res.json()).error).toMatchObject({ type: 'rate_limit_error', code: 'url_ingest_rate_limited' })
    expect(ingest).toHaveBeenCalledTimes(20)

    // Per key: another key is not held back.
    ingest.mockResolvedValue({ ok: true, media: { mediaId: 'm1', url: STORED, type: 'image', mimeType: 'image/png', size: 2048, durationSeconds: null } })
    auth.mockResolvedValue({ ok: true, principal: { keyId: 'k2', ownerId: 'user-1', scopes: ['media'] }, rateLimit: RATE })
    expect((await post({ url: 'https://x/a.png' })).status).toBe(201)
  })

  it.each([
    [{ code: 'remote_http_error', status: 404 }, 400, /HTTP 404/],
    [{ code: 'not_a_file' }, 400, /web page/],
    [{ code: 'unsupported_type' }, 400, /not SVG or HEIC/],
    [{ code: 'too_large', maxSize: 104857600 }, 400, /100 MB/],
    [{ code: 'empty_file', size: 0 }, 400, /empty/],
    [{ code: 'blocked_url' }, 400, /public internet address/],
    [{ code: 'fetch_timeout' }, 400, /60 seconds/],
    [{ code: 'fetch_failed' }, 400, /connect/],
    [{ code: 'storage_failed' }, 500, /could not be stored/],
    [
      { code: 'storage_limit_reached', refusal: { message: 'This file would take media storage past the 1 GB included in the Free plan.' } },
      402,
      /past the 1 GB included in the Free plan/,
    ],
  ])('answers the ingest failure %o with its code', async (failure, status, message) => {
    ingest.mockResolvedValueOnce({ ok: false, failure })
    const res = await post({ url: 'https://x/a.png', attachToPostIds: ['p1'] })
    expect(res.status).toBe(status)
    const { error } = await res.json()
    expect(error).toMatchObject({ code: failure.code, param: 'url', type: status === 500 ? 'api_error' : 'invalid_request_error' })
    expect(error.message).toMatch(message)
    expect(attach).not.toHaveBeenCalled()
  })
})

describe('POST /api/v1/media {upload}', () => {
  const UPLOAD = { filename: 'demo.mp4', mimeType: 'video/mp4', size: 48_213_044 }

  it('mints a one-time address on the agent upload endpoint, for the posts named', async () => {
    const res = await post({ upload: UPLOAD, attachToPostIds: ['p1'] })
    expect(res.status).toBe(201)
    expect(mintUploadTicket).toHaveBeenCalledWith({ userId: 'user-1', workspaceId: 'ws-1', postIds: ['p1'] })
    expect(await res.json()).toEqual({
      object: 'media_upload',
      uploadUrl: `https://api.antwork.io/uploads/${'T'.repeat(43)}`,
      method: 'PUT',
      expiresAt: '2026-10-22T10:10:00.000Z',
      attachesTo: ['p1'],
      maxBytes: 1073741824,
    })
    // Nothing is fetched, and the link limit is not spent.
    expect(ingest).not.toHaveBeenCalled()
    expect(withIdempotency).not.toHaveBeenCalled()
  })

  it.each([
    ['both sources', { url: 'https://x/a.png', upload: UPLOAD }, 'invalid_body', 'upload'],
    ['neither', { attachToPostIds: [] }, 'invalid_body', 'url'],
    ['upload not an object', { upload: 'demo.mp4' }, 'invalid_body', 'upload'],
    ['no filename', { upload: { ...UPLOAD, filename: '' } }, 'invalid_body', 'upload.filename'],
    ['an unsupported type', { upload: { ...UPLOAD, mimeType: 'image/svg+xml' } }, 'unsupported_type', 'upload.mimeType'],
    ['no size', { upload: { ...UPLOAD, size: 0 } }, 'invalid_body', 'upload.size'],
    ['an image over 10 MB', { upload: { filename: 'a.png', mimeType: 'image/png', size: 10_485_761 } }, 'too_large', 'upload.size'],
    ['a video over 1 GB', { upload: { ...UPLOAD, size: 1_073_741_825 } }, 'too_large', 'upload.size'],
  ])('refuses %s before minting', async (_label, body, code, param) => {
    const res = await post(body)
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatchObject({ code, param })
    expect(mintUploadTicket).not.toHaveBeenCalled()
  })

  it("refuses an upload that would overfill the owner's media storage, before minting", async () => {
    ;(checkMediaStorage as jest.Mock).mockResolvedValueOnce({
      ok: false,
      refusal: { code: 'storage_limit_reached', message: 'This file would take media storage past the 10 GB included in the Pro plan.' },
    })
    const res = await post({ upload: UPLOAD })
    expect(checkMediaStorage).toHaveBeenCalledWith({ workspaceId: 'ws-1', actorId: 'user-1', incomingBytes: UPLOAD.size })
    expect(res.status).toBe(402)
    expect((await res.json()).error).toMatchObject({
      type: 'invalid_request_error',
      code: 'storage_limit_reached',
      param: 'upload.size',
    })
    expect(mintUploadTicket).not.toHaveBeenCalled()
  })

  it("checks the posts are the caller's before minting", async () => {
    const res = await post({ upload: UPLOAD, attachToPostIds: ['theirs'] })
    expect(res.status).toBe(404)
    expect(mintUploadTicket).not.toHaveBeenCalled()
  })
})
