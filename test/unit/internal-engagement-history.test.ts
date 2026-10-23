/**
 * `src/lib/metrics/engagement-history.ts` behind the internal
 * `engagement-history` route: MCP `get_engagement_history` once
 * `ENGAGEMENT_HISTORY_VIA_NEXT` is on, and `GET /api/v1/analytics/daily`.
 *
 * `test/fixtures/engagement-history-contract.json` holds a store and what the
 * agent's Python answers on it (`expected`, written by
 * `agent-service/tests/mcp/test_engagement_history_via_next.py`). The route
 * runs on the same store at the same clock and must answer exactly that, so
 * flipping the switch changes no tool result. The pytest feeds these answers
 * to the tool with the switch on and requires the switch-off result.
 */

import { readFileSync } from 'fs'
import { join } from 'path'

type Doc = Record<string, unknown>
interface Case {
  name: string
  workspaceId: string
  args: { days?: number; post_id?: string }
  expected: Doc
}
interface Store {
  workspaces: Record<string, Doc>
  dailyMetrics: Record<string, Record<string, Doc>>
  accounts: Record<string, Doc>
  accountSnapshots: Record<string, Doc>
  posts: Record<string, Doc>
  postSnapshots: Record<string, Doc>
}

const fixture = JSON.parse(
  readFileSync(join(process.cwd(), 'test/fixtures/engagement-history-contract.json'), 'utf8'),
) as { now: string; actorId: string; store: Store; cases: Case[] }

let failFollowers = false

/** Firestore's semantics as far as these reads go: a filter or an order drops docs without the field. */
function query(docs: Record<string, Doc>, filters: Array<[string, string, unknown]> = [], order?: string): unknown {
  const run = () => {
    let rows = Object.entries(docs).filter(([, d]) =>
      filters.every(([f, op, v]) => {
        if (!(f in d)) return false
        const have = d[f] as string
        if (op === '==') return have === v
        if (op === '>=') return have !== null && have >= (v as string)
        if (op === '<=') return have !== null && have <= (v as string)
        throw new Error(`op ${op}`)
      }),
    )
    if (order) {
      rows = rows.filter(([, d]) => order in d)
      rows.sort(([ia, a], [ib, b]) => (a[order] as string).localeCompare(b[order] as string) || ia.localeCompare(ib))
    }
    return { docs: rows.map(([id, d]) => ({ id, data: () => structuredClone(d) })) }
  }
  return {
    where: (f: string, op: string, v: unknown) => query(docs, [...filters, [f, op, v]], order),
    orderBy: (f: string) => query(docs, filters, f),
    get: async () => {
      if (failFollowers && docs === fixture.store.accountSnapshots) throw new Error('missing index')
      return run()
    },
  }
}

jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: jest.fn(async () => true) }))
jest.mock('@/lib/workspace-access', () => ({
  workspaceBillingOwner: jest.fn(async (_workspaceId: string, actorId: string) => actorId),
  isWorkspaceMember: jest.fn(async (actor: string, wid: string) => actor === 'u1' && (wid === 'ws1' || wid === 'ws2')),
}))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async (_e: unknown, _s: string, o: { body?: unknown } = {}) =>
    new Response(JSON.stringify(o.body ?? {}), { status: 500 }),
  ),
}))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => {
      const s = fixture.store
      const docs: Record<string, Record<string, Doc>> = {
        workspaces: s.workspaces,
        social_accounts: s.accounts,
        account_metric_snapshots: s.accountSnapshots,
        posts: s.posts,
        post_metric_snapshots: s.postSnapshots,
      }
      return {
        ...(query(docs[name]) as object),
        doc: (id: string) => ({
          get: async () => ({ exists: id in docs[name], id, data: () => structuredClone(docs[name][id]) }),
          collection: (sub: string) => {
            if (name !== 'workspaces' || sub !== 'daily_metrics') throw new Error(`unexpected ${name}/${sub}`)
            return query(s.dailyMetrics[id] ?? {})
          },
        }),
      }
    },
  }),
}))

import { POST } from '@/app/api/internal/workspace/[workspaceId]/engagement-history/route'
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth'
import { clampHistoryDays, workspaceEngagementHistory } from '@/lib/metrics/engagement-history'

const call = (workspaceId: string, body: unknown) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  POST({ json: async () => body } as any, { params: Promise.resolve({ workspaceId }) })

/** What the agent sends for a tool call: `days` defaults to 30 on the workspace table only. */
const bodyFor = (c: Case) =>
  c.args.post_id
    ? { actorId: fixture.actorId, days: c.args.days ?? null, postId: c.args.post_id }
    : { actorId: fixture.actorId, days: c.args.days ?? 30 }

beforeAll(() => jest.spyOn(Date, 'now').mockReturnValue(Date.parse(fixture.now)))
afterAll(() => jest.restoreAllMocks())
beforeEach(() => {
  failFollowers = false
})

describe('engagement-history contract fixture (the Python answer)', () => {
  it.each(fixture.cases.map((c) => [c.name, c] as const))('%s', async (_name, c) => {
    const res = await call(c.workspaceId, bodyFor(c))
    const body = await res.json()
    if (c.expected.error === 'Post not found.') {
      expect(res.status).toBe(404)
      expect(body).toEqual({ error: 'post_not_found', message: 'Post not found.' })
      return
    }
    expect(res.status).toBe(200)
    expect(body).toEqual(c.expected)
  })
})

describe('engagement-history route', () => {
  it('refuses a caller without the agent identity', async () => {
    ;(verifyGoogleOidcRequest as jest.Mock).mockResolvedValueOnce(false)
    expect((await call('ws1', { actorId: 'u1' })).status).toBe(401)
  })

  it('refuses an actor outside the workspace', async () => {
    expect((await call('ws9', { actorId: 'u1' })).status).toBe(403)
    expect((await call('ws1', { actorId: 'u2' })).status).toBe(403)
  })

  it.each([
    [{}, 'actorId is required.'],
    [{ actorId: 'u1', days: 2.5 }, 'days must be an integer.'],
    [{ actorId: 'u1', days: '7' }, 'days must be an integer.'],
    [{ actorId: 'u1', postId: 7 }, 'postId must be a string.'],
    [{ actorId: 'u1', postId: '' }, 'postId must be a string.'],
  ])('refuses a malformed body %j', async (body, message) => {
    const res = await call('ws1', body)
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'invalid_arguments', message })
  })

  it('answers an empty followers table when its read fails, and keeps the engagement rows', async () => {
    failFollowers = true
    const expected = fixture.cases.find((c) => c.name === 'workspace_7_days')!.expected
    const body = await (await call('ws1', { actorId: 'u1', days: 7 })).json()
    expect(body.rows).toEqual(expected.rows)
    expect(body.followers).toEqual({ ...(expected.followers as Doc), rows: [], rowCount: 0 })
  })
})

describe('clampHistoryDays', () => {
  it.each([
    [undefined, 30],
    [null, 30],
    [0, 30],
    [-4, 1],
    [1, 1],
    [400, 365],
    [7.9, 7],
  ])('%p → %p', (days, out) => expect(clampHistoryDays(days)).toBe(out))

  it('caps a long window at 365 days', async () => {
    const out = await workspaceEngagementHistory('ws1', { days: 400 })
    expect(out.days).toBe(365)
    expect(out.startDate).toBe('2025-10-21')
  })
})
