/**
 * `POST /api/workspace/[id]/media/ingest`: the browser's add-from-link, for an
 * image pasted or dropped as html (#2712). The server fetches it through the
 * same `ingestUrl` as MCP `add_media(url)` and `POST /api/v1/media` `{url}`.
 */

jest.mock('@/lib/api-auth', () => ({ verifyAuthAndSubscription: jest.fn(async () => ({ userId: 'u1' })) }))
jest.mock('@/lib/workspace-access', () => ({ isWorkspaceMember: jest.fn(async (u: string) => u === 'u1') }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async (e: unknown) => new Response(JSON.stringify({ error: String(e) }), { status: 500 })),
}))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({ collection: () => ({ doc: () => ({ get: async () => ({ exists: true, data: () => ({ isActive: true }) }) }) }) }),
}))
jest.mock('@/lib/media/ingest-url', () => ({ ingestUrl: jest.fn() }))

import { NextRequest } from 'next/server'
import { POST } from '@/app/api/workspace/[workspaceId]/media/ingest/route'
import { ingestUrl } from '@/lib/media/ingest-url'
import { isWorkspaceMember } from '@/lib/workspace-access'
import { __resetRateLimitForTests } from '@/lib/rate-limit'

const ingest = ingestUrl as jest.Mock
const call = (body: unknown) =>
  POST(
    new NextRequest('http://localhost/api/workspace/ws1/media/ingest', { method: 'POST', body: JSON.stringify(body) }),
    { params: Promise.resolve({ workspaceId: 'ws1' }) },
  )

beforeEach(() => {
  ingest.mockReset()
  __resetRateLimitForTests()
})

it('stores the link and answers the library file', async () => {
  const media = { mediaId: 'm1', url: 'https://firebasestorage.googleapis.com/x', type: 'image', mimeType: 'image/png', size: 9, durationSeconds: null }
  ingest.mockResolvedValue({ ok: true, media, reused: false })
  const res = await call({ url: ' https://cdn.example.com/a.png ' })
  expect(res.status).toBe(201)
  expect(await res.json()).toEqual({ ...media, reused: false })
  expect(ingest).toHaveBeenCalledWith({ workspaceId: 'ws1', userId: 'u1', sourceUrl: 'https://cdn.example.com/a.png', savedVia: 'web' })
})

it('answers the link\'s own failure with its code', async () => {
  ingest.mockResolvedValue({ ok: false, failure: { code: 'unsupported_type' } })
  const res = await call({ url: 'https://cdn.example.com/a.svg' })
  expect(res.status).toBe(400)
  expect((await res.json()).code).toBe('unsupported_type')
})

it('answers which drive, why, and which limit, for the page\'s own text', async () => {
  ingest.mockResolvedValue({ ok: false, failure: { code: 'private_link', provider: 'google_drive', reason: 'restricted' } })
  expect(await (await call({ url: 'https://drive.google.com/file/d/x/view' })).json()).toMatchObject({
    code: 'private_link',
    provider: 'google_drive',
    reason: 'restricted',
  })
  ingest.mockResolvedValue({ ok: false, failure: { code: 'too_large', size: 2, maxSize: 1 } })
  expect(await (await call({ url: 'https://cdn.example.com/a.mp4' })).json()).toMatchObject({ code: 'too_large', maxSize: 1 })
  ingest.mockResolvedValue({ ok: false, failure: { code: 'remote_http_error', status: 404 } })
  expect(await (await call({ url: 'https://cdn.example.com/gone.png' })).json()).toMatchObject({ code: 'remote_http_error', hostStatus: 404 })
})

it('answers a storage refusal in the web shape the plan toast reads', async () => {
  ingest.mockResolvedValue({
    ok: false,
    failure: { code: 'storage_limit_reached', refusal: { code: 'storage_limit_reached', message: 'Full', upgradeHref: '/billing', nextPlan: 'business', usedBytes: 1, limitBytes: 1 } },
  })
  const res = await call({ url: 'https://cdn.example.com/a.png' })
  expect(res.status).toBe(402)
  expect(await res.json()).toMatchObject({ code: 'storage_limit_reached', upgradeHref: '/billing' })
})

it('refuses a missing url and a non-member without fetching', async () => {
  expect((await call({})).status).toBe(400)
  ;(isWorkspaceMember as jest.Mock).mockResolvedValueOnce(false)
  expect((await call({ url: 'https://x.com/a.png' })).status).toBe(403)
  expect(ingest).not.toHaveBeenCalled()
})

it('limits links that store nothing, and not the ones that do', async () => {
  ingest.mockResolvedValue({ ok: false, failure: { code: 'not_a_file' } })
  for (let i = 0; i < 20; i++) expect((await call({ url: `https://x.com/${i}` })).status).toBe(400)
  expect((await call({ url: 'https://x.com/last' })).status).toBe(429)
})
