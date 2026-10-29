/**
 * `src/lib/workspaces/agent-workspace-reads.ts` behind the internal
 * `user/[userId]/workspaces` and `workspace/[id]/social-accounts` routes: MCP
 * `list_workspaces` and `list_social_accounts` once `WORKSPACE_READS_VIA_NEXT`
 * is on.
 *
 * `test/fixtures/workspace-reads-contract.json` holds a store and the calls.
 * `route` is this route's answer, written here with
 * `WORKSPACE_READS_CONTRACT_WRITE=1`; the pytest
 * (`agent-service/tests/mcp/test_workspace_reads_via_next.py`) records the
 * tool result through the old Python path (`expected`) and requires the tool
 * fed `route` to give exactly that.
 */

import { readFileSync, writeFileSync } from 'fs'
import { join } from 'path'

type Doc = Record<string, unknown>
interface Case {
  name: string
  kind: 'workspaces' | 'accounts'
  userId: string
  activeWorkspace: string | null
  route?: { status: number; body: Doc }
}
interface Quota {
  plan: string
  used: number
  limit: number | null
  remaining: number | null
  cycleStart: string
  cycleEnd: string
  workspaces: { used: number; limit: number | null; remaining: number | null }
  indexUnavailable?: boolean
}

const FIXTURE_PATH = join(process.cwd(), 'test/fixtures/workspace-reads-contract.json')
const fixture = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as {
  now: string
  store: Record<string, Record<string, Doc>>
  quota: Record<string, Quota>
  cases: Case[]
}
const RECORD = process.env.WORKSPACE_READS_CONTRACT_WRITE === '1'

class FakeTs {
  constructor(readonly iso: string) {}
  get nanoseconds() {
    const frac = this.iso.match(/\.(\d+)Z$/)?.[1] ?? ''
    return Number((frac + '000000000').slice(0, 9))
  }
  toDate() {
    return new Date(Date.parse(this.iso))
  }
}
const decode = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(decode)
  if (value && typeof value === 'object') {
    const o = value as Doc
    if (Object.keys(o).length === 1 && typeof o.__ts === 'string') return new FakeTs(o.__ts)
    return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, decode(v)]))
  }
  return value
}

let store: Record<string, Record<string, Doc>>
let failSnapshots = false

type Filter = [string, string, unknown]
function query(coll: string, filters: Filter[] = [], order?: [string, string], limit?: number): unknown {
  return {
    where: (f: string, op: string, v: unknown) => query(coll, [...filters, [f, op, v]], order, limit),
    orderBy: (f: string, dir: string) => query(coll, filters, [f, dir], limit),
    limit: (n: number) => query(coll, filters, order, n),
    get: async () => {
      if (failSnapshots && coll === 'account_metric_snapshots') throw new Error('missing index')
      let ids = Object.keys(store[coll] ?? {})
        .sort()
        .filter((id) =>
          filters.every(([f, op, v]) => {
            const have = store[coll][id][f]
            if (op === '==') return have === v
            if (op === 'array-contains') return Array.isArray(have) && have.includes(v)
            if (op === '>=') return typeof have === 'string' && have >= (v as string)
            throw new Error(`op ${op}`)
          }),
        )
      if (order) {
        const [f, dir] = order
        ids.sort((a, b) => {
          const c = String(store[coll][a][f]).localeCompare(String(store[coll][b][f]))
          return dir === 'desc' ? -c : c
        })
      }
      if (limit !== undefined) ids = ids.slice(0, limit)
      return { docs: ids.map((id) => ({ id, data: () => store[coll][id] })) }
    },
  }
}

jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: jest.fn(async () => true) }))
jest.mock('@/lib/workspace-access', () => ({
  workspaceBillingOwner: jest.fn(async (_workspaceId: string, actorId: string) => actorId),
  isWorkspaceMember: jest.fn(async (actor: string, wid: string) =>
    ((store.workspaces[wid]?.members as string[] | undefined) ?? []).includes(actor),
  ),
}))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async (_e: unknown, _s: string, o: { body?: unknown } = {}) =>
    new Response(JSON.stringify(o.body ?? {}), { status: 500 }),
  ),
}))
jest.mock('@/lib/quota-helpers', () => ({
  getPostQuotaSnapshot: jest.fn(async (userId: string) => {
    const q = fixture.quota[userId]
    if (!q) throw new Error('quota unavailable')
    return {
      plan: q.plan,
      used: q.used,
      limit: q.limit,
      remaining: q.remaining,
      cycle: { start: new Date(q.cycleStart), end: new Date(q.cycleEnd) },
      ...(q.indexUnavailable ? { indexUnavailable: true } : {}),
    }
  }),
  getWorkspaceQuota: jest.fn(async (userId: string) => {
    const q = fixture.quota[userId]
    if (!q) throw new Error('quota unavailable')
    return { plan: q.plan, ...q.workspaces }
  }),
}))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (coll: string) => ({
      ...(query(coll) as object),
      doc: (id: string) => ({
        get: async () => ({ id, exists: id in (store[coll] ?? {}), data: () => store[coll]?.[id] }),
      }),
    }),
  }),
}))

import { POST as workspacesRoute } from '@/app/api/internal/user/[userId]/workspaces/route'
import { POST as accountsRoute } from '@/app/api/internal/workspace/[workspaceId]/social-accounts/route'
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth'
import { resetFollowerSummaryCache, socialAccountsForAgent } from '@/lib/workspaces/agent-workspace-reads'

const call = (c: Pick<Case, 'kind' | 'userId' | 'activeWorkspace'>) =>
  c.kind === 'workspaces'
    ? // eslint-disable-next-line @typescript-eslint/no-explicit-any
      workspacesRoute({ json: async () => ({}) } as any, { params: Promise.resolve({ userId: c.userId }) })
    : accountsRoute(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        { json: async () => ({ actorId: c.userId }) } as any,
        { params: Promise.resolve({ workspaceId: c.activeWorkspace as string }) },
      )
const json = async (res: Response) => ({ status: res.status, body: (await res.json()) as Doc })

beforeAll(() => jest.spyOn(Date, 'now').mockReturnValue(Date.parse(fixture.now)))
afterAll(() => {
  jest.restoreAllMocks()
  if (RECORD) writeFileSync(FIXTURE_PATH, JSON.stringify(fixture, null, 2) + '\n')
})
beforeEach(() => {
  store = decode(structuredClone(fixture.store)) as typeof store
  failSnapshots = false
  resetFollowerSummaryCache()
})

describe('workspace reads contract fixture (the MCP tool calls)', () => {
  it.each(fixture.cases.map((c) => [c.name, c] as const))('%s', async (_name, c) => {
    const answer = await json(await call(c))
    if (RECORD) {
      c.route = answer
      return
    }
    expect(answer).toEqual(c.route)
  })
})

describe('workspaces and social-accounts routes', () => {
  it('a plans user reads as their tier, not the legacy `plan` field', async () => {
    const base = { plan: 'free', billingModel: 'plans' }
    store.users = {
      ...(store.users ?? {}),
      'u-agency': { ...base, proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'agency' },
      'u-pro': { ...base, proSubscriptionId: 'sub_2', proStatus: 'active', proPlan: 'builder' },
      'u-trial': { ...base, trialPlan: 'business', proTrialEndsAt: { toMillis: () => Date.parse('2099-01-01T00:00:00.000Z') } },
      'u-legacy': { plan: 'free' },
    }
    const account = async (userId: string) =>
      (await json(await call({ kind: 'workspaces', userId, activeWorkspace: null }))).body.account as Doc
    expect((await account('u-agency')).plan).toBe('agency')
    expect((await account('u-pro')).plan).toBe('pro')
    expect(await account('u-trial')).toMatchObject({ plan: 'trial', trialPlan: 'business', trialEndsAt: '2099-01-01T00:00:00.000Z' })
    expect((await account('u-legacy')).plan).toBe('free')
  })

  it('refuse a caller without the agent identity', async () => {
    ;(verifyGoogleOidcRequest as jest.Mock).mockResolvedValue(false)
    expect((await call({ kind: 'workspaces', userId: 'u1', activeWorkspace: null })).status).toBe(401)
    expect((await call({ kind: 'accounts', userId: 'u1', activeWorkspace: 'ws-a' })).status).toBe(401)
    ;(verifyGoogleOidcRequest as jest.Mock).mockResolvedValue(true)
  })

  it('social-accounts refuses an actor who is not a member', async () => {
    expect((await call({ kind: 'accounts', userId: 'u1', activeWorkspace: 'ws-z' })).status).toBe(403)
  })

  it('a failed follower read leaves the accounts and no followers', async () => {
    failSnapshots = true
    const out = await socialAccountsForAgent('ws-a')
    expect(out.accounts).toHaveLength(3)
    expect(out.followers).toEqual({})
  })

  it('caches follower summaries for an hour', async () => {
    await socialAccountsForAgent('ws-a')
    failSnapshots = true
    expect(Object.keys((await socialAccountsForAgent('ws-a')).followers).sort()).toEqual(['acc1', 'acc2', 'acc3'])
  })
})
