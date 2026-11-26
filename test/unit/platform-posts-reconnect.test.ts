/**
 * #3433: an X account whose refresh token was revoked, read back through
 * MCP `fetch_platform_posts` (`fetchWorkspacePlatformPosts`) and
 * `POST /api/v1/accounts/{id}/platform-posts:fetch`.
 *
 * The real X fetcher runs under the real `fetchPlatformPosts`; only the token
 * refresh is stubbed, throwing the sentence `refreshXToken` throws once X
 * refuses the refresh token for good. That read answered "The read failed on
 * our side ... try again later" and filed an `$exception`; it is a reconnect,
 * said as one, and logged. A refresh that failed for another reason is still
 * reported.
 */
import { NextRequest } from 'next/server'

type Doc = Record<string, unknown>
const accounts: Record<string, Doc> = {
  'acc-x': { workspaceId: 'ws-1', platform: 'x', accountHandle: 'brand', accountName: 'Brand', isActive: true, accessToken: 'x-token', refreshToken: 'x-refresh' },
}

const REVOKED =
  'X account needs to be reconnected. The refresh token has expired or been revoked. Please reconnect your X account in the social media settings.'

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => ({
      doc: (id: string) => ({
        get: async () => {
          const data = name === 'social_accounts' ? accounts[id] : undefined
          return { id, exists: !!data, data: () => data }
        },
        set: async () => undefined,
      }),
    }),
  }),
}))
const refreshXToken = jest.fn()
jest.mock('@/lib/platforms/x/token', () => ({ isXTokenExpired: () => true, refreshXToken: (...a: unknown[]) => refreshXToken(...a) }))
const ensureValidToken = jest.fn()
jest.mock('@/lib/platforms/common/token-utils', () => ({ ensureValidToken: (...a: unknown[]) => ensureValidToken(...a) }))
jest.mock('@/lib/platforms/common/post-fetchers', () => ({
  getRefreshFn: jest.fn(async () => undefined),
  getFetcher: jest.fn(async () => jest.requireActual('@/lib/platforms/x/fetcher')),
}))
jest.mock('@/lib/workspaces/agent-workspace-reads', () => ({
  workspaceSocialAccountsForAgent: jest.fn(async () => Object.entries(accounts).map(([id, a]) => ({ id, ...a }))),
}))
jest.mock('@/lib/workspace-access', () => ({
  isWorkspaceMember: jest.fn(async (actor?: string, wid?: string) => actor === 'user-1' && wid === 'ws-1'),
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/api-error', () => ({ serverErrorResponse: jest.fn(async () => new Response('{}', { status: 500 })) }))
jest.mock('@/lib/log', () => ({ log: { warn: jest.fn(), info: jest.fn(), error: jest.fn() } }))
jest.mock('@/lib/api-v1/authenticate', () => ({ authenticateApiV1: jest.fn() }))

import { fetchWorkspacePlatformPosts } from '@/lib/platforms/common/workspace-platform-posts'
import { POST as restRoute } from '@/app/api/v1/accounts/[accountId]/platform-posts:fetch/route'
import { authenticateApiV1 } from '@/lib/api-v1/authenticate'
import { reportServerError } from '@/lib/server-error-reporting'
import { serverErrorResponse } from '@/lib/api-error'

let keyId = 0
beforeEach(() => {
  jest.clearAllMocks()
  ensureValidToken.mockResolvedValue('x-token')
  refreshXToken.mockRejectedValue(new Error(REVOKED))
  global.fetch = jest.fn(async () => {
    throw new Error('X was asked for posts with a dead token')
  }) as typeof fetch
  ;(authenticateApiV1 as jest.Mock).mockImplementation(async () => ({
    ok: true,
    principal: { keyId: `reconnect-${++keyId}`, ownerId: 'user-1', scopes: ['read'] },
    rateLimit: { allowed: true, limit: 10000, remaining: 9999, resetAt: new Date('2026-12-01T00:00:00Z'), retryAfterSeconds: 0, scope: 'ok' },
  }))
})

const mcpEntry = async () => {
  const all = await fetchWorkspacePlatformPosts('ws-1', { maxPosts: 10, actorId: 'user-1' })
  if (!all.ok) throw new Error('read refused')
  return all.entries[0]
}

const rest = async (body: Doc = {}) => {
  const res = await restRoute(
    new NextRequest('https://antwork.io/api/v1/accounts/acc-x/platform-posts:fetch', { method: 'POST', body: JSON.stringify(body) }),
    { params: Promise.resolve({ accountId: 'acc-x' }) },
  )
  return { status: res.status, body: await res.json() }
}

describe('a revoked X sign-in on fetch_platform_posts', () => {
  it('MCP: the entry says to reconnect, and nothing is reported', async () => {
    const entry = await mcpEntry()
    expect(entry).toMatchObject({
      accountId: 'acc-x',
      posts: [],
      postCount: 0,
      fetchError: { reason: 'reconnect_required', message: expect.stringContaining('reconnect it in Antwork') },
    })
    expect(String((entry.fetchError as Doc).message)).not.toMatch(/on our side|try again later/)
    expect(reportServerError).not.toHaveBeenCalled()
    expect(global.fetch).not.toHaveBeenCalled()
  })

  it('MCP: an expired token with no refresh token reads as a reconnect too', async () => {
    ensureValidToken.mockRejectedValue(new Error('No refresh token available for x account. Please reconnect your account.'))
    expect((await mcpEntry()).fetchError).toMatchObject({ reason: 'reconnect_required' })
    expect(reportServerError).not.toHaveBeenCalled()
  })

  it('MCP: a refresh that failed for another reason is still reported', async () => {
    refreshXToken.mockRejectedValue(new Error('Failed to refresh X token: upstream 500'))
    expect((await mcpEntry()).fetchError).toMatchObject({ reason: 'read_failed' })
    expect(reportServerError).toHaveBeenCalledTimes(1)
    expect(reportServerError).toHaveBeenCalledWith(expect.any(Error), 'platform_posts.fetch', { workspaceId: 'ws-1', platform: 'x' })
  })

  it('REST: 409 token_invalid with the reconnect sentence, not a 500', async () => {
    const res = await rest({ maxPosts: 10 })
    expect(res).toMatchObject({
      status: 409,
      body: { error: { code: 'token_invalid', message: expect.stringContaining('reconnect it in Antwork') } },
    })
    expect(serverErrorResponse).not.toHaveBeenCalled()
  })
})
