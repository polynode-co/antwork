/**
 * `buildConnectLinks` (`src/lib/connections/connect-links.ts`) behind the
 * internal `workspace/[id]/connect-urls` route: MCP `get_connection_urls`.
 * `GET /api/v1/workspaces/{id}/connect-urls` answers from the same builder.
 *
 * `test/fixtures/connect-urls-contract.json` holds a store, a frozen clock, the
 * secret and the calls. `route` is this route's answer, written here with
 * `CONNECT_URLS_CONTRACT_WRITE=1`; the pytest
 * (`agent-service/tests/mcp/test_connect_urls_via_next.py`) requires the tool
 * fed `route` to answer `expected`, recorded through the old Python builder.
 * This file also requires the links themselves to be the ones the Python made.
 */

import { readFileSync, writeFileSync } from 'fs'
import { join } from 'path'

type Doc = Record<string, unknown>
interface Case {
  name: string
  userId: string
  workspaceId: string
  expected: { connectionUrls: Record<string, string>; alreadyConnected: string[]; notConnected: string[]; comingSoon: Doc; requirements: Doc }
  route?: { status: number; body: Doc }
}

const FIXTURE_PATH = join(process.cwd(), 'test/fixtures/connect-urls-contract.json')
const fixture = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as {
  now: string
  secret: string
  appUrl: string
  store: Record<string, Record<string, Doc>>
  cases: Case[]
}
const RECORD = process.env.CONNECT_URLS_CONTRACT_WRITE === '1'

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

type Filter = [string, string, unknown]
function query(coll: string, filters: Filter[] = []): unknown {
  return {
    where: (f: string, op: string, v: unknown) => query(coll, [...filters, [f, op, v]]),
    get: async () => ({
      docs: Object.keys(store[coll] ?? {})
        .sort()
        .filter((id) =>
          filters.every(([f, op, v]) => {
            if (op !== '==') throw new Error(`op ${op}`)
            return store[coll][id][f] === v
          }),
        )
        .map((id) => ({ id, data: () => store[coll][id] })),
    }),
  }
}

jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: jest.fn(async () => true) }))
// The plan limit has its own test (`connect-account-limit.test.ts`); this contract is the links.
jest.mock('@/lib/connections/connect-account-limit', () => ({ connectAccountLimit: jest.fn(async () => null) }))
jest.mock('@/lib/workspace-access', () => ({
  isWorkspaceMember: jest.fn(async (actor: string, wid: string) =>
    ((store.workspaces[wid]?.members as string[] | undefined) ?? []).includes(actor),
  ),
}))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async (_e: unknown, _s: string, o: { body?: unknown } = {}) =>
    new Response(JSON.stringify(o.body ?? {}), { status: 500 }),
  ),
}))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({ collection: (coll: string) => query(coll) }),
}))

import { POST } from '@/app/api/internal/workspace/[workspaceId]/connect-urls/route'
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth'

const call = async (userId: string, workspaceId: string) => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const res = await POST({ json: async () => ({ actorId: userId }) } as any, { params: Promise.resolve({ workspaceId }) })
  return { status: res.status, body: (await res.json()) as Doc }
}

const env = { ...process.env }
beforeAll(() => {
  jest.spyOn(Date, 'now').mockReturnValue(Date.parse(fixture.now))
  process.env.MCP_CONNECT_SECRET = fixture.secret
  process.env.APP_URL = fixture.appUrl
})
afterAll(() => {
  jest.restoreAllMocks()
  process.env = env
  if (RECORD) writeFileSync(FIXTURE_PATH, JSON.stringify(fixture, null, 2) + '\n')
})
beforeEach(() => {
  store = decode(structuredClone(fixture.store)) as typeof store
})

describe('connect-urls contract fixture (the MCP tool calls)', () => {
  it.each(fixture.cases.map((c) => [c.name, c] as const))('%s', async (_name, c) => {
    const answer = await call(c.userId, c.workspaceId)
    // The links, the lists and the notes the old Python builder made, byte for byte.
    const body = answer.body as { urls: Record<string, string> } & Doc
    expect(body.urls).toEqual(c.expected.connectionUrls)
    expect(Object.keys(body.urls)).toEqual(Object.keys(c.expected.connectionUrls))
    expect(body.alreadyConnected).toEqual(c.expected.alreadyConnected)
    expect(body.notConnected).toEqual(c.expected.notConnected)
    expect(body.comingSoon).toEqual(c.expected.comingSoon)
    expect(body.requirements).toEqual(c.expected.requirements)
    if (RECORD) {
      c.route = answer
      return
    }
    expect(answer).toEqual(c.route)
  })
})

describe('connect-urls route', () => {
  it('refuses a caller without the agent identity', async () => {
    ;(verifyGoogleOidcRequest as jest.Mock).mockResolvedValueOnce(false)
    expect((await call('u1', 'ws-a')).status).toBe(401)
  })

  it('refuses an actor who is not a member, minting nothing', async () => {
    expect(await call('u9', 'ws-a')).toEqual({ status: 403, body: { error: 'Actor is not a member of this workspace' } })
  })

  it('fails rather than hand out links that cannot verify', async () => {
    delete process.env.MCP_CONNECT_SECRET
    try {
      expect(await call('u1', 'ws-a')).toEqual({ status: 500, body: { error: 'Failed to build connection URLs.' } })
    } finally {
      process.env.MCP_CONNECT_SECRET = fixture.secret
    }
  })
})
