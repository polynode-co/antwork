/**
 * `GET /api/v1/posts?attention=true`: MCP `list_posts(attention=true)` on the
 * REST API. `agentAttention` itself (the buckets, `advice`, `stale`, the read
 * bound) is `agent-attention.test.ts`'s; here it is mocked, and what is
 * pinned is the route: the scope, the workspace, `limit` per bucket, the
 * filters it refuses, and that the answer is the engine's, unchanged.
 */

import { GET } from '@/app/api/v1/posts/route'
import { authenticateApiV1 } from '@/lib/api-v1/authenticate'
import { resolveWorkspace } from '@/lib/api-v1/workspace'
import { agentAttention } from '@/lib/posts/agent-post-reads'
import { listPosts } from '@/lib/posts/list-posts'
import { DOCUMENTED_ERROR_CODES } from '@/lib/api-v1/documented-codes'

jest.mock('@/lib/api-v1/authenticate', () => ({ authenticateApiV1: jest.fn() }))
jest.mock('@/lib/api-v1/workspace', () => ({ ...jest.requireActual('@/lib/api-v1/workspace'), resolveWorkspace: jest.fn() }))
jest.mock('@/lib/posts/agent-post-reads', () => ({
  ...jest.requireActual('@/lib/posts/agent-post-reads'),
  agentAttention: jest.fn(),
}))
jest.mock('@/lib/posts/list-posts', () => ({ ...jest.requireActual('@/lib/posts/list-posts'), listPosts: jest.fn() }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => ({}), adminDb: {} }))

const auth = authenticateApiV1 as jest.Mock
const resolve = resolveWorkspace as jest.Mock
const attention = agentAttention as jest.Mock

const RATE = {
  allowed: true, limit: 10000, remaining: 9999,
  resetAt: new Date('2026-11-09T00:00:00Z'), retryAfterSeconds: 0, scope: 'ok' as const,
}
const VIEW = {
  attentionCounts: { failed: 1, pendingApproval: 0, drafts: 7, upcoming: 2 },
  failed: [{ id: 'p1', accountId: 'acc-x', platform: 'x', status: 'failed', time: '2026-11-09T09:00:00', text: 'hi', advice: 'Reconnect X.' }],
  pendingApproval: [],
  drafts: [{ id: 'p2', accountId: 'acc-ig', platform: 'instagram', status: 'draft', time: null, text: 'a draft', stale: true, mediaRequired: true }],
  upcoming: [],
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const get = (qs: string) => GET({ url: `https://antwork.io/api/v1/posts${qs}`, headers: new Headers() } as any)
const json = async (res: Response) => ({ status: res.status, body: await res.json() })

beforeEach(() => {
  jest.clearAllMocks()
  auth.mockResolvedValue({ ok: true, principal: { keyId: 'k1', ownerId: 'user-1', scopes: ['read'] }, rateLimit: RATE })
  resolve.mockResolvedValue({ ok: true, workspaceId: 'ws-1' })
  attention.mockResolvedValue(VIEW)
})

describe('GET /api/v1/posts?attention=true', () => {
  it('answers what authentication refused, and asks for `read`', async () => {
    auth.mockResolvedValueOnce({ ok: false, response: new Response('{}', { status: 401 }) })
    expect((await get('?attention=true')).status).toBe(401)
    expect(auth).toHaveBeenCalledWith(expect.anything(), { scope: 'read' })
    expect(attention).not.toHaveBeenCalled()
  })

  it("answers agentAttention's buckets for the workspace, five per bucket by default, as MCP", async () => {
    const res = await get('?attention=true&workspaceId=ws-1')
    const { status, body } = await json(res)
    expect(status).toBe(200)
    expect(res.headers.get('X-RateLimit-Remaining')).toBe('9999')
    expect(resolve).toHaveBeenCalledWith('user-1', 'ws-1')
    expect(attention).toHaveBeenCalledWith({ workspaceId: 'ws-1', perBucket: 5 })
    expect(body).toEqual({ object: 'post_attention', workspaceId: 'ws-1', ...VIEW })
    expect(listPosts).not.toHaveBeenCalled()
  })

  it('takes `limit` as posts per bucket, up to 10', async () => {
    await get('?attention=true&limit=10')
    expect(attention).toHaveBeenCalledWith({ workspaceId: 'ws-1', perBucket: 10 })
  })

  it('attention=false is the ordinary list', async () => {
    ;(listPosts as jest.Mock).mockResolvedValueOnce({ ok: true, posts: [], nextCursor: null })
    const { status, body } = await json(await get('?attention=false'))
    expect(status).toBe(200)
    expect(body).toEqual({ object: 'list', posts: [], nextCursor: null })
    expect(attention).not.toHaveBeenCalled()
  })

  it.each([
    ['attention is not a boolean', '?attention=yes', 400, 'invalid_filter', 'attention'],
    ['limit 0', '?attention=true&limit=0', 400, 'invalid_limit', 'limit'],
    ['limit 11', '?attention=true&limit=11', 400, 'invalid_limit', 'limit'],
    ['limit as text', '?attention=true&limit=five', 400, 'invalid_limit', 'limit'],
    ['a status beside it', '?attention=true&status=draft', 400, 'invalid_filter', 'status'],
    ['an account beside it', '?attention=true&accountId=acc-x', 400, 'invalid_filter', 'accountId'],
    ['a cursor beside it', '?attention=true&cursor=abc', 400, 'invalid_filter', 'cursor'],
  ])('refuses %s before reading anything', async (_label, qs, status, code, param) => {
    const res = await json(await get(qs))
    expect(res.status).toBe(status)
    expect(res.body.error).toMatchObject({ code, param })
    expect(DOCUMENTED_ERROR_CODES).toContain(code)
    expect(attention).not.toHaveBeenCalled()
  })

  it.each([
    ['workspace_required', 400],
    ['workspace_not_found', 404],
  ])('answers the workspace refusal %s with %i', async (code, status) => {
    resolve.mockResolvedValueOnce({ ok: false, code, message: 'pick one' })
    const res = await json(await get('?attention=true'))
    expect(res.status).toBe(status)
    expect(res.body.error).toMatchObject({ code, param: 'workspaceId' })
    expect(DOCUMENTED_ERROR_CODES).toContain(code)
    expect(attention).not.toHaveBeenCalled()
  })

  it('reports a failed read as a 500', async () => {
    attention.mockRejectedValueOnce(new Error('index building'))
    expect((await get('?attention=true')).status).toBe(500)
  })
})
