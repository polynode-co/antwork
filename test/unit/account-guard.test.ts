/**
 * `accountIssues` / `accountDispatchRefusal` (`src/lib/posts/account-guard.ts`):
 * the account check every MCP dispatch runs first, ported from the agent.
 *
 * `test/fixtures/account-guard-contract.json` holds the accounts and, per
 * case, what the old Python `_check_account_health` (`expectedIssues`) and
 * `_account_health_refusal` (`expected`) answered, with the same clock and
 * secret, so the reconnect tokens are byte-identical. The routes then pass the
 * refusal through unchanged, first, before any other check.
 */

import { readFileSync } from 'fs'
import { join } from 'path'

type Doc = Record<string, unknown>
interface Case {
  name: string
  accountId: string | null
  verb: string
  expected: Doc | null
  expectedIssues: Doc[]
}

const FIXTURE_PATH = join(process.cwd(), 'test/fixtures/account-guard-contract.json')
const fixture = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as {
  now: string
  secret: string
  appUrl: string
  store: { social_accounts: Record<string, Doc> }
  cases: Case[]
}

let posts: Record<string, Doc>
const updates: Array<{ id: string; data: Doc }> = []

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => ({
      doc: (id: string) => ({
        get: async () => {
          const data = name === 'posts' ? posts[id] : fixture.store.social_accounts[id]
          return { id, exists: data !== undefined, data: () => data }
        },
        update: async (data: Doc) => updates.push({ id, data }),
      }),
    }),
  }),
}))
jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: jest.fn(async () => true) }))
// The actor is a member; whether one is, is internal-actor.test.ts's question.
jest.mock('@/lib/workspace-access', () => ({
  ...jest.requireActual('@/lib/workspace-access'),
  canInWorkspace: jest.fn(async () => true),
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async () => new Response('{"error":"boom"}', { status: 500 })),
}))
// Nothing past the account check may run for a refused post.
jest.mock('@/lib/posts/publish-post', () => ({
  publishPostById: jest.fn(async () => {
    throw new Error('dispatched past the account check')
  }),
  scheduleStoredPost: jest.fn(async () => {
    throw new Error('dispatched past the account check')
  }),
}))
jest.mock('@/lib/posts/retry-post', () => ({
  requeueFailedPost: jest.fn(async () => {
    throw new Error('dispatched past the account check')
  }),
}))
jest.mock('@/lib/posts/dispatch-guards', () => ({
  dispatchRefusal: jest.fn(async () => {
    throw new Error('dispatched past the account check')
  }),
}))

import { accountDispatchRefusal, accountIssues, draftAccountWarnings } from '@/lib/posts/account-guard'
import { reportServerError } from '@/lib/server-error-reporting'
import { publishPostById } from '@/lib/posts/publish-post'
import { POST as publishRoute } from '@/app/api/internal/workspace/[workspaceId]/publish-post/route'
import { POST as scheduleRoute } from '@/app/api/internal/workspace/[workspaceId]/schedule-post/route'
import { POST as retryRoute } from '@/app/api/internal/workspace/[workspaceId]/retry-post/route'

const env = { ...process.env }
beforeAll(() => {
  jest.spyOn(Date, 'now').mockReturnValue(Date.parse(fixture.now))
  process.env.MCP_CONNECT_SECRET = fixture.secret
  process.env.APP_URL = fixture.appUrl
})
afterAll(() => {
  jest.restoreAllMocks()
  process.env = env
})
beforeEach(() => {
  posts = {}
  updates.length = 0
})

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v))

describe('account guard contract fixture (the old Python check)', () => {
  it.each(fixture.cases.map((c) => [c.name, c] as const))('%s', async (_name, c) => {
    expect(clone(await accountIssues('ws-a', c.accountId, 'u1'))).toEqual(c.expectedIssues)
    expect(clone(await accountDispatchRefusal('ws-a', c.accountId, 'u1', c.verb))).toEqual(c.expected)
  })

  it('names the draft warnings the agent named: reconnect and payment, not a missing account', async () => {
    const ids = fixture.cases.map((c) => c.accountId).filter((id): id is string => !!id)
    const warnings = clone(await draftAccountWarnings('ws-a', ids, 'u1'))
    for (const c of fixture.cases.filter((c) => c.accountId)) {
      expect(warnings[c.accountId!]).toEqual(
        c.expectedIssues.filter((i) => i.issue === 'needs_reconnect' || i.issue === 'pending_payment'),
      )
    }
  })

  it('reports an unsigned link instead of hiding it', async () => {
    delete process.env.MCP_CONNECT_SECRET
    try {
      const [issue] = await accountIssues('ws-a', 'acc-expired', 'u1')
      expect(issue.reauthUrl).toBeNull()
      expect(reportServerError).toHaveBeenCalledWith(expect.any(Error), 'posts.account_guard.mint', { workspaceId: 'ws-a' })
    } finally {
      process.env.MCP_CONNECT_SECRET = fixture.secret
    }
  })
})

describe('the dispatch routes run it first', () => {
  const refusalFor = (name: string) => fixture.cases.find((c) => c.name === name)!
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const call = async (route: any, body: Doc) => {
    const res = await route({ json: async () => body }, { params: Promise.resolve({ workspaceId: 'ws-a' }) })
    return { status: res.status, body: (await res.json()) as Doc }
  }

  it.each([
    ['publish-post', publishRoute, {}, 'an expired token needs a reconnect'],
    // A time already past: the account is still answered first.
    ['schedule-post', scheduleRoute, { scheduledFor: '2020-01-01T00:00:00Z' }, 'a broken token with no name falls back to the id'],
    ['retry-post', retryRoute, {}, 'an account that does not exist'],
  ] as const)('%s', async (_label, route, extra, caseName) => {
    const c = refusalFor(caseName)
    posts.p1 = { workspaceId: 'ws-a', accountId: c.accountId, platform: 'x', status: 'failed' }
    expect(await call(route, { postId: 'p1', actorId: 'u1', ...extra })).toEqual({ status: 409, body: c.expected })
    expect(updates).toEqual([])
  })

  it('a healthy account goes on to the rest of the sequence', async () => {
    posts.p1 = { workspaceId: 'ws-a', accountId: 'acc-ok', platform: 'linkedin', status: 'draft' }
    await call(publishRoute, { postId: 'p1', actorId: 'u1' })
    expect(publishPostById).toHaveBeenCalled()
  })

  it('without an actor the route refuses before the account check or anything after it', async () => {
    ;(publishPostById as jest.Mock).mockClear()
    posts.p1 = { workspaceId: 'ws-a', accountId: 'acc-expired', platform: 'instagram', status: 'draft' }
    expect(await call(publishRoute, { postId: 'p1' })).toMatchObject({ status: 400, body: { error: 'invalid_arguments' } })
    expect(publishPostById).not.toHaveBeenCalled()
  })
})
