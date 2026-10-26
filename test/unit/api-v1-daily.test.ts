/**
 * A8: `GET /api/v1/analytics/daily`, MCP `get_engagement_history`'s tables.
 *
 * The tables themselves are pinned to the agent's Python by
 * `internal-engagement-history.test.ts`; this file holds the endpoint: scope,
 * rate headers, `days` bounds, the post read (another owner's, a deleted one
 * and one outside the named workspace are all 404), and that the defaults are
 * MCP's (30 days for the workspace, the whole history for a post).
 */
import { GET } from '@/app/api/v1/analytics/daily/route'
import { authenticateApiV1 } from '@/lib/api-v1/authenticate'
import { resolveWorkspace } from '@/lib/api-v1/workspace'
import { loadOwnPost } from '@/lib/api-v1/send'
import { postEngagementHistory, workspaceEngagementHistory } from '@/lib/metrics/engagement-history'
import { getDailyEngagement } from '@/lib/api-v1/spec/analytics'

jest.mock('@/lib/api-v1/authenticate', () => ({ authenticateApiV1: jest.fn() }))
jest.mock('@/lib/api-v1/workspace', () => ({ resolveWorkspace: jest.fn() }))
jest.mock('@/lib/api-v1/send', () => ({ loadOwnPost: jest.fn() }))
jest.mock('@/lib/metrics/engagement-history', () => ({
  workspaceEngagementHistory: jest.fn(),
  postEngagementHistory: jest.fn(),
}))
jest.mock('@/lib/api-v1/errors', () => ({
  ...jest.requireActual('@/lib/api-v1/errors'),
  apiServerError: jest.fn(() => new Response(JSON.stringify({ error: { code: 'internal_error' } }), { status: 500 })),
}))

const auth = authenticateApiV1 as jest.Mock
const resolve = resolveWorkspace as jest.Mock
const ownPost = loadOwnPost as jest.Mock
const wsHistory = workspaceEngagementHistory as jest.Mock
const postHistory = postEngagementHistory as jest.Mock
const RATE = {
  allowed: true, limit: 10000, remaining: 9999,
  resetAt: new Date('2026-10-23T00:00:00Z'), retryAfterSeconds: 0, scope: 'ok' as const,
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const req = (q = '') => ({ url: `https://antwork.io/api/v1/analytics/daily${q}`, headers: new Headers() }) as any
const call = async (q?: string) => {
  const res = await GET(req(q))
  return { status: res.status, headers: res.headers, body: await res.json() }
}
const TABLE = { schema: { fields: [] }, rows: [], rowCount: 0 }

beforeEach(() => {
  jest.clearAllMocks()
  auth.mockResolvedValue({ ok: true, principal: { keyId: 'k1', ownerId: 'user-1', scopes: ['read'] }, rateLimit: RATE })
  resolve.mockResolvedValue({ ok: true, workspaceId: 'ws-1' })
  ownPost.mockImplementation(async (id: string) =>
    id === 'p1' ? { id, data: () => ({ workspaceId: 'ws-1', ownerId: 'user-1' }) } : null,
  )
  wsHistory.mockResolvedValue({ ...TABLE, workspaceId: 'ws-1', days: 30, followers: TABLE })
  postHistory.mockResolvedValue({ ...TABLE, postId: 'p1', workspaceId: 'ws-1', days: null })
})

it('needs the read scope and answers what authentication refused', async () => {
  auth.mockResolvedValue({ ok: false, response: new Response('{}', { status: 401 }) })
  expect((await GET(req())).status).toBe(401)
  expect(auth).toHaveBeenCalledWith(expect.anything(), { scope: 'read' })
  expect(getDailyEngagement.scope).toBe('read')
})

it('answers the workspace table, 30 days by default as on MCP, with rate headers', async () => {
  const { status, headers, body } = await call()
  expect(status).toBe(200)
  expect(body).toEqual({ object: 'engagement_history', ...TABLE, workspaceId: 'ws-1', days: 30, followers: TABLE })
  expect(wsHistory).toHaveBeenCalledWith('ws-1', { days: 30 })
  expect(headers.get('X-RateLimit-Limit')).toBe('10000')
})

it('passes days and workspaceId through', async () => {
  await call('?days=7&workspaceId=ws-1')
  expect(resolve).toHaveBeenCalledWith('user-1', 'ws-1')
  expect(wsHistory).toHaveBeenCalledWith('ws-1', { days: 7 })
})

it.each(['0', '366', '2.5', 'abc', '-1'])('refuses days=%s with invalid_filter', async (days) => {
  const { status, body } = await call(`?days=${days}`)
  expect(status).toBe(400)
  expect(body.error).toMatchObject({ code: 'invalid_filter', param: 'days' })
  expect(wsHistory).not.toHaveBeenCalled()
})

it('answers 1 and 365 days, the bounds the spec states', async () => {
  expect((await call('?days=1')).status).toBe(200)
  expect((await call('?days=365')).status).toBe(200)
  expect(getDailyEngagement.params?.find((p) => p.name === 'days')?.schema).toMatchObject({ minimum: 1, maximum: 365 })
})

it.each([
  ['workspace_not_found', 404],
  ['workspace_required', 400],
])('answers %s from the workspace resolution', async (code, status) => {
  resolve.mockResolvedValue({ ok: false, code, message: 'm' })
  const res = await call('?workspaceId=ws-x')
  expect(res.status).toBe(status)
  expect(res.body.error).toMatchObject({ code, param: 'workspaceId' })
})

describe('postId', () => {
  it("answers the post's whole history by default, from the post's own workspace", async () => {
    const { status, body } = await call('?postId=p1')
    expect(status).toBe(200)
    expect(body.object).toBe('engagement_history')
    expect(postHistory).toHaveBeenCalledWith('ws-1', 'p1', { days: null })
    expect(resolve).not.toHaveBeenCalled()
  })

  it('takes days', async () => {
    await call('?postId=p1&days=3')
    expect(postHistory).toHaveBeenCalledWith('ws-1', 'p1', { days: 3 })
  })

  it.each([
    ['another owner’s or a deleted post', '?postId=p-theirs'],
    ['a post outside the workspace named', '?postId=p1&workspaceId=ws-2'],
  ])('%s is 404 post_not_found', async (_label, q) => {
    const { status, body } = await call(q)
    expect(status).toBe(404)
    expect(body.error).toMatchObject({ code: 'post_not_found', param: 'postId' })
    expect(postHistory).not.toHaveBeenCalled()
  })

  it('a post the engine cannot see is 404 too', async () => {
    postHistory.mockResolvedValue(null)
    expect((await call('?postId=p1')).status).toBe(404)
  })
})

it('reports an unexpected failure', async () => {
  wsHistory.mockRejectedValue(new Error('boom'))
  expect((await call()).status).toBe(500)
})
