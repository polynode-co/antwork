/**
 * `POST /api/client/[token]/decision`: a client's answer from their client
 * link. The link decides the workspace (never the request), the link must
 * have the `review` scope, the engine is called as `client:<linkId>` via
 * `client_link`, and the route is rate limited before it reads anything.
 */
import { NextRequest } from 'next/server'

const resolve = jest.fn()
jest.mock('@/lib/client-links/client-links', () => ({ resolveClientLinkToken: (...a: unknown[]) => resolve(...a) }))

const approve = jest.fn()
const changes = jest.fn()
jest.mock('@/lib/posts/approve-post', () => ({
  approvePost: (...a: unknown[]) => approve(...a),
  requestChanges: (...a: unknown[]) => changes(...a),
}))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: async () => new Response(JSON.stringify({ code: 'failed' }), { status: 500 }),
}))

import { POST } from '@/app/api/client/[token]/decision/route'
import { __resetRateLimitForTests } from '@/lib/rate-limit'

const TOKEN = 't'.repeat(43)
const LINK = { id: 'link1', workspaceId: 'ws1', ownerId: 'owner', scopes: ['review'] }

function call(body: unknown, ip = '203.0.113.7') {
  const request = new NextRequest(`https://app.test/api/client/${TOKEN}/decision`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify(body),
  })
  return POST(request, { params: Promise.resolve({ token: TOKEN }) })
}

beforeEach(() => {
  jest.clearAllMocks()
  __resetRateLimitForTests()
  resolve.mockImplementation(async (_token: string, scope?: string) => (scope && !LINK.scopes.includes(scope) ? null : LINK))
  approve.mockResolvedValue({ ok: true, postId: 'p1', sent: 'scheduled', at: new Date('2026-11-01T10:00:00Z') })
  changes.mockResolvedValue({ ok: true, postId: 'p1' })
})

it('approves as the client, in the link workspace', async () => {
  const res = await call({ postId: 'p1', decision: 'approve' })
  expect(res.status).toBe(200)
  expect(resolve).toHaveBeenCalledWith(TOKEN, 'review')
  expect(approve).toHaveBeenCalledWith({ postId: 'p1', workspaceId: 'ws1', actor: 'client:link1', via: 'client_link' })
  expect(await res.json()).toMatchObject({ ok: true, decision: 'approve', sent: 'scheduled' })
})

it('requests changes with the note', async () => {
  const res = await call({ postId: 'p1', decision: 'changes', note: 'Drop the garlic knots' })
  expect(res.status).toBe(200)
  expect(changes).toHaveBeenCalledWith(expect.objectContaining({ workspaceId: 'ws1', actor: 'client:link1', note: 'Drop the garlic knots' }))
})

it("answers a post from another workspace as not found (the engine's refusal)", async () => {
  approve.mockResolvedValue({ ok: false, refusal: { kind: 'not_found' } })
  const res = await call({ postId: 'elsewhere', decision: 'approve' })
  expect(res.status).toBe(404)
  // The request cannot pick the workspace: it is always the link's.
  expect(approve.mock.calls[0][0].workspaceId).toBe('ws1')
})

it('refuses a link without the review scope, or a dead one, as not found', async () => {
  resolve.mockResolvedValue(null)
  const res = await call({ postId: 'p1', decision: 'approve' })
  expect(res.status).toBe(404)
  expect(approve).not.toHaveBeenCalled()
})

it('words a post already answered', async () => {
  approve.mockResolvedValue({ ok: false, refusal: { kind: 'not_pending', status: 'scheduled' } })
  const res = await call({ postId: 'p1', decision: 'approve' })
  expect(res.status).toBe(409)
  expect((await res.json()).code).toBe('not_pending')
})

it('refuses a malformed body', async () => {
  expect((await call({ postId: 'p1', decision: 'publish' })).status).toBe(400)
  expect((await call({ postId: '../x', decision: 'approve' })).status).toBe(400)
  expect((await call({ postId: 'p1', decision: 'changes', note: 'x'.repeat(2001) })).status).toBe(400)
})

it('rate limits a caller before reading the link', async () => {
  for (let i = 0; i < 30; i++) expect((await call({ postId: 'p1', decision: 'approve' })).status).toBe(200)
  resolve.mockClear()
  const res = await call({ postId: 'p1', decision: 'approve' })
  expect(res.status).toBe(429)
  expect(res.headers.get('Retry-After')).toBeTruthy()
  expect(resolve).not.toHaveBeenCalled()
  // Another caller is not affected.
  expect((await call({ postId: 'p1', decision: 'approve' }, '198.51.100.9')).status).toBe(200)
})
