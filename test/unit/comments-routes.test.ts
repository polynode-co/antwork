/**
 * The three ways into comments answer the same engine the same way:
 * `GET`/`POST /api/v1/posts/{id}/comments`, the agent's internal
 * `post-comments` / `reply-comment` routes, and the web app's
 * `/api/posts/{id}/comments`. The engine (`src/lib/comments/service.ts`) is
 * mocked; `comments-service.test.ts` runs it. Here: scopes, body checks,
 * each refusal's code and status, and the Idempotency-Key.
 */
import { GET as v1List, POST as v1Reply } from '@/app/api/v1/posts/[postId]/comments/route'
import { POST as internalList } from '@/app/api/internal/workspace/[workspaceId]/post-comments/route'
import { POST as internalReply } from '@/app/api/internal/workspace/[workspaceId]/reply-comment/route'
import { GET as webList, POST as webReply } from '@/app/api/posts/[postId]/comments/route'
import { GET as v1AccountList, POST as v1AccountReply } from '@/app/api/v1/accounts/[accountId]/comments/route'
import { authenticateApiV1 } from '@/lib/api-v1/authenticate'
import { withIdempotency } from '@/lib/api-v1/idempotency'
import { listPostComments, replyToPostComment } from '@/lib/comments/service'
import { RECONNECT_FOR_COMMENTS_NEXT_STEP } from '@/lib/comments/reconnect-link'
import { verifyAuthAndSubscription } from '@/lib/api-auth'

jest.mock('@/lib/api-v1/authenticate', () => ({ authenticateApiV1: jest.fn() }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async () => Response.json({ error: 'failed' }, { status: 500 })),
}))
jest.mock('@/lib/api-auth', () => ({ verifyAuthAndSubscription: jest.fn() }))
jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: jest.fn(async () => true) }))
jest.mock('@/lib/workspace-access', () => ({
  isWorkspaceMember: jest.fn(async (uid: string) => uid === 'user-1'),
  canInWorkspace: jest.fn(async (uid: string) => uid === 'user-1'),
}))
jest.mock('@/lib/api-v1/idempotency', () => ({
  withIdempotency: jest.fn(
    async (_req: unknown, _owner: string, _body: unknown, headers: Record<string, string>, run: () => Promise<{ status: number; body: unknown }>) => {
      const answer = await run()
      return Response.json(answer.body, { status: answer.status, headers })
    },
  ),
}))
jest.mock('@/lib/comments/service', () => ({
  listPostComments: jest.fn(),
  replyToPostComment: jest.fn(),
  DEFAULT_COMMENTS_LIMIT: 20,
  MAX_COMMENTS_LIMIT: 50,
}))

const auth = authenticateApiV1 as jest.Mock
const list = listPostComments as jest.Mock
const reply = replyToPostComment as jest.Mock
const webAuth = verifyAuthAndSubscription as jest.Mock

const RATE = {
  allowed: true, limit: 10000, remaining: 9999,
  resetAt: new Date('2026-09-24T00:00:00Z'), retryAfterSeconds: 0, scope: 'ok' as const,
}
const PAGE = {
  ok: true, postId: 'p1', platform: 'mastodon', accountId: 'acc1', nextCursor: null,
  reply: { allowed: true, topLevel: true },
  comments: [{ id: 'c1', parentId: '555', author: { name: 'A', handle: '@a', avatarUrl: null }, text: 'hi', createdAt: null, canReply: true, replies: [] }],
}
const UNSUPPORTED = { ok: false, code: 'comments_unsupported', status: 409, message: "TikTok doesn't share comments.", reason: 'no_comments_api' }

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const req = (body?: unknown, query = '') => ({ json: async () => body ?? {}, headers: new Headers(), nextUrl: new URL(`https://x/y${query}`) }) as any
const byPost = (id: string) => ({ params: Promise.resolve({ postId: id }) })
const byWorkspace = (id: string) => ({ params: Promise.resolve({ workspaceId: id }) })
const byAccount = (id: string) => ({ params: Promise.resolve({ accountId: id }) })

beforeEach(() => {
  jest.clearAllMocks()
  auth.mockResolvedValue({ ok: true, principal: { keyId: 'k', ownerId: 'user-1', scopes: ['read', 'write'], environment: 'live' }, rateLimit: RATE })
  webAuth.mockResolvedValue({ userId: 'user-1' })
  list.mockResolvedValue(PAGE)
  reply.mockResolvedValue({ ok: true, postId: 'p1', platform: 'mastodon', comment: PAGE.comments[0] })
})

describe('REST v1', () => {
  it('GET asks for the read scope and answers the page without `ok`', async () => {
    const res = await v1List(req(undefined, '?limit=5&cursor=abc'), byPost('p1'))
    expect(auth.mock.calls[0][1]).toEqual({ scope: 'read' })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).not.toHaveProperty('ok')
    expect(body.comments).toHaveLength(1)
    expect(list).toHaveBeenCalledWith('p1', { actorId: 'user-1', surface: 'api' }, { limit: 5, cursor: 'abc' })
  })

  it('GET refuses a bad limit, and words each engine refusal with its code', async () => {
    expect((await (await v1List(req(undefined, '?limit=99'), byPost('p1'))).json()).error.code).toBe('invalid_limit')
    list.mockResolvedValue(UNSUPPORTED)
    const res = await v1List(req(), byPost('p1'))
    expect(res.status).toBe(409)
    expect((await res.json()).error).toMatchObject({ code: 'comments_unsupported', type: 'invalid_request_error' })
    list.mockResolvedValue({ ok: false, code: 'platform_error', status: 502, message: 'down' })
    const down = await v1List(req(), byPost('p1'))
    expect(down.status).toBe(502)
    expect((await down.json()).error).toMatchObject({ code: 'platform_error', type: 'api_error' })
  })

  it('POST asks for the write scope, checks the body, and is idempotent on the path and body', async () => {
    const res = await v1Reply(req({ text: 'thanks', commentId: 'c1' }), byPost('p1'))
    expect(auth.mock.calls[0][1]).toEqual({ scope: 'write' })
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ postId: 'p1', platform: 'mastodon', comment: PAGE.comments[0] })
    expect((withIdempotency as jest.Mock).mock.calls[0][2]).toEqual({ postId: 'p1', action: 'comment', commentId: 'c1', text: 'thanks' })
    expect(reply).toHaveBeenCalledWith('p1', 'c1', 'thanks', { actorId: 'user-1', surface: 'api' })

    expect((await (await v1Reply(req({}), byPost('p1'))).json()).error.code).toBe('invalid_text')
    expect((await (await v1Reply(req({ text: 'x', commentId: 4 }), byPost('p1'))).json()).error.code).toBe('invalid_body')
    reply.mockResolvedValue({ ok: false, code: 'invalid_text', status: 400, message: 'too long' })
    const long = await v1Reply(req({ text: 'x' }), byPost('p1'))
    expect(long.status).toBe(400)
    expect((await long.json()).error).toMatchObject({ code: 'invalid_text', param: 'text' })
  })
})

describe("REST v1, an account's own post by its network id (#3367)", () => {
  const OUTSIDE = { ...PAGE, postId: null, platformPostId: '1849', moderation: { allowed: false } }

  it('GET reads by `platformPostId`, with the read scope', async () => {
    list.mockResolvedValue(OUTSIDE)
    const res = await v1AccountList(req(undefined, '?platformPostId=1849&limit=5'), byAccount('acc1'))
    expect(auth.mock.calls[0][1]).toEqual({ scope: 'read' })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toMatchObject({ accountId: 'acc1', platformPostId: '1849', platform: 'mastodon' })
    expect(body).not.toHaveProperty('postId')
    expect(list).toHaveBeenCalledWith({ accountId: 'acc1', platformPostId: '1849' }, { actorId: 'user-1', surface: 'api' }, { limit: 5, cursor: null })
  })

  it('GET refuses a missing platformPostId, and answers not_own_post as a 404', async () => {
    const missing = await v1AccountList(req(), byAccount('acc1'))
    expect(missing.status).toBe(400)
    expect((await missing.json()).error).toMatchObject({ code: 'invalid_filter', param: 'platformPostId' })
    expect(list).not.toHaveBeenCalled()

    list.mockResolvedValue({ ok: false, code: 'not_own_post', status: 404, message: 'not the account’s own' })
    const refused = await v1AccountList(req(undefined, '?platformPostId=999'), byAccount('acc1'))
    expect(refused.status).toBe(404)
    expect((await refused.json()).error).toMatchObject({ code: 'not_own_post', param: 'platformPostId' })
  })

  it('POST replies with the write scope, idempotent on the account, post and body', async () => {
    reply.mockResolvedValue({ ok: true, postId: null, platformPostId: '1849', platform: 'mastodon', comment: PAGE.comments[0] })
    const res = await v1AccountReply(req({ platformPostId: '1849', commentId: 'c1', text: 'thanks' }), byAccount('acc1'))
    expect(auth.mock.calls[0][1]).toEqual({ scope: 'write' })
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ accountId: 'acc1', platformPostId: '1849', platform: 'mastodon', comment: PAGE.comments[0] })
    expect((withIdempotency as jest.Mock).mock.calls[0][2]).toEqual({ accountId: 'acc1', platformPostId: '1849', action: 'comment', commentId: 'c1', text: 'thanks' })
    expect(reply).toHaveBeenCalledWith({ accountId: 'acc1', platformPostId: '1849' }, 'c1', 'thanks', { actorId: 'user-1', surface: 'api' })

    expect((await (await v1AccountReply(req({ text: 'x' }), byAccount('acc1'))).json()).error).toMatchObject({ code: 'invalid_body', param: 'platformPostId' })
    reply.mockResolvedValue({ ok: false, code: 'not_own_post', status: 404, message: 'no' })
    const refused = await v1AccountReply(req({ platformPostId: '999', text: 'x' }), byAccount('acc1'))
    expect(refused.status).toBe(404)
    expect((await refused.json()).error).toMatchObject({ code: 'not_own_post', param: 'platformPostId' })
  })
})

describe('internal (MCP)', () => {
  it("reads and replies on an account's own post by accountId and platformPostId", async () => {
    await internalList(req({ actorId: 'user-1', accountId: 'acc1', platformPostId: '1849' }), byWorkspace('ws-1'))
    expect(list).toHaveBeenCalledWith({ accountId: 'acc1', platformPostId: '1849' }, { actorId: 'user-1', workspaceId: 'ws-1', surface: 'mcp' }, { limit: 20, cursor: null })
    await internalReply(req({ actorId: 'user-1', accountId: 'acc1', platformPostId: '1849', text: 'hi' }), byWorkspace('ws-1'))
    expect(reply).toHaveBeenCalledWith({ accountId: 'acc1', platformPostId: '1849' }, null, 'hi', { actorId: 'user-1', workspaceId: 'ws-1', surface: 'mcp' })
    // Both a post id and an account post is no single post.
    expect((await internalList(req({ actorId: 'user-1', postId: 'p1', accountId: 'acc1', platformPostId: '1849' }), byWorkspace('ws-1'))).status).toBe(400)
  })

  it('reads as the actor in the path workspace, on the mcp surface', async () => {
    const res = await internalList(req({ actorId: 'user-1', postId: 'p1', limit: 20 }), byWorkspace('ws-1'))
    expect(res.status).toBe(200)
    expect(list).toHaveBeenCalledWith('p1', { actorId: 'user-1', workspaceId: 'ws-1', surface: 'mcp' }, { limit: 20, cursor: null })
  })

  it('answers a refusal as a machine code the agent re-emits', async () => {
    list.mockResolvedValue(UNSUPPORTED)
    const res = await internalList(req({ actorId: 'user-1', postId: 'p1' }), byWorkspace('ws-1'))
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'comments_unsupported', message: UNSUPPORTED.message, reason: 'no_comments_api' })
  })

  it("hands a reconnect refusal the account's signed reconnect link, once for the account (#3543)", async () => {
    const RECONNECT = {
      ok: false, code: 'reconnect_for_comments', status: 409,
      message: "The network refused this account's permission to read or reply to comments. Reconnect the account and try again.",
      reconnect: { platform: 'facebook', accountId: 'fb1' },
    }
    const secret = process.env.MCP_CONNECT_SECRET
    process.env.MCP_CONNECT_SECRET = 'test-secret'
    try {
      list.mockResolvedValue(RECONNECT)
      reply.mockResolvedValue(RECONNECT)
      for (const res of [
        await internalList(req({ actorId: 'user-1', postId: 'p1' }), byWorkspace('ws-1')),
        await internalReply(req({ actorId: 'user-1', postId: 'p1', text: 'hi' }), byWorkspace('ws-1')),
      ]) {
        expect(res.status).toBe(409)
        const body = await res.json()
        expect(body).toMatchObject({ error: 'reconnect_for_comments', message: RECONNECT.message, accountId: 'fb1', nextStep: RECONNECT_FOR_COMMENTS_NEXT_STEP })
        const url = new URL(body.reconnectUrl)
        expect(url.pathname).toBe('/connect/facebook')
        expect(Object.fromEntries(url.searchParams)).toMatchObject({ workspaceId: 'ws-1', userId: 'user-1', reauthenticate: 'true', accountId: 'fb1' })
        expect(url.searchParams.get('mcpToken')).toBeTruthy()
        expect(body).not.toHaveProperty('reconnect')
      }
      // No signing secret: the link is the Connections page, never none.
      delete process.env.MCP_CONNECT_SECRET
      const body = await (await internalList(req({ actorId: 'user-1', postId: 'p1' }), byWorkspace('ws-1'))).json()
      expect(new URL(body.reconnectUrl).pathname).toBe('/workspace/ws-1/connections')
    } finally {
      if (secret === undefined) delete process.env.MCP_CONNECT_SECRET
      else process.env.MCP_CONNECT_SECRET = secret
    }
  })

  it('refuses a non-member and a malformed body', async () => {
    expect((await internalReply(req({ actorId: 'other', postId: 'p1', text: 'x' }), byWorkspace('ws-1'))).status).toBe(403)
    expect((await internalReply(req({ actorId: 'user-1', postId: 'p1' }), byWorkspace('ws-1'))).status).toBe(400)
    expect(reply).not.toHaveBeenCalled()
  })

  it('replies to the post when no comment is named', async () => {
    await internalReply(req({ actorId: 'user-1', postId: 'p1', text: 'hello' }), byWorkspace('ws-1'))
    expect(reply).toHaveBeenCalledWith('p1', null, 'hello', { actorId: 'user-1', workspaceId: 'ws-1', surface: 'mcp' })
  })
})

describe('web', () => {
  it('reads and replies as the signed-in user', async () => {
    expect((await webList(req(), byPost('p1'))).status).toBe(200)
    expect(list).toHaveBeenCalledWith('p1', { actorId: 'user-1' }, { cursor: null })
    expect((await webReply(req({ text: 'hi', commentId: 'c1' }), byPost('p1'))).status).toBe(200)
    expect(reply).toHaveBeenCalledWith('p1', 'c1', 'hi', { actorId: 'user-1' })
  })

  it('answers a refusal with its code and reason', async () => {
    list.mockResolvedValue(UNSUPPORTED)
    const res = await webList(req(), byPost('p1'))
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ error: 'comments_unsupported', reason: 'no_comments_api' })
  })
})
