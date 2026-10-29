/**
 * `createWorkspaceForUser` (`src/lib/workspace-provisioning.ts`) behind the
 * internal `user/[userId]/workspace` route: MCP `create_workspace`.
 *
 * `test/fixtures/create-workspace-contract.json` holds the calls. `route` is this route's answer to `request`,
 * written here with `CREATE_WORKSPACE_CONTRACT_WRITE=1`; the pytest
 * (`agent-service/tests/mcp/test_create_workspace_via_next.py`) requires the
 * tool fed `route` to answer `expected`, recorded through the old Python
 * checks.
 */

import { readFileSync, writeFileSync } from 'fs'
import { join } from 'path'

type Doc = Record<string, unknown>
interface Case {
  name: string
  userId: string
  request: Doc
  route?: { status: number; body: Doc }
}

const FIXTURE_PATH = join(process.cwd(), 'test/fixtures/create-workspace-contract.json')
const fixture = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as { cases: Case[] }
const RECORD = process.env.CREATE_WORKSPACE_CONTRACT_WRITE === '1'

let added: Doc[]
let held: Set<string>
let existing: Array<{ id: string; data: Doc }>

jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: jest.fn(async () => true) }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async (_e: unknown, _s: string, o: { body?: unknown } = {}) =>
    new Response(JSON.stringify(o.body ?? {}), { status: 500 }),
  ),
}))
jest.mock('firebase-admin/firestore', () => ({ Timestamp: { now: () => '<now>' } }))
jest.mock('@/lib/signup-gate', () => {
  const actual = jest.requireActual('@/lib/signup-gate')
  return {
    ...actual,
    checkNewSignup: jest.fn(async (userId: string) =>
      held.has(userId) ? { held: true, reason: 'disposable_email' } : { held: false },
    ),
  }
})
jest.mock('@/lib/firebase-admin', () => {
  const query = {
    get: async () => ({ docs: existing.map((d) => ({ id: d.id, get: (k: string) => d.data[k] })) }),
  }
  return {
    getAdminDb: () => ({
      collection: () => ({
        where: () => query,
        add: async (data: Doc) => {
          added.push(data)
          return { id: 'ws-new' }
        },
        doc: (id?: string) => ({ id: id ?? 'ws-new', get: async () => ({ exists: false, data: () => undefined }) }),
      }),
      // The provision path's transaction (see workspace-provisioning-race.test.ts
      // for one that models contention).
      runTransaction: async <T,>(fn: (tx: unknown) => Promise<T>) =>
        fn({
          get: async (target: { get?: () => Promise<unknown> }) => (target.get ? target.get() : { exists: false }),
          create: (_ref: unknown, data: Doc) => added.push(data),
          set: () => undefined,
        }),
    }),
  }
})

import { POST } from '@/app/api/internal/user/[userId]/workspace/route'

const call = async (userId: string, body: Doc) => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const res = await POST({ json: async () => body } as any, { params: Promise.resolve({ userId }) })
  return { status: res.status, body: (await res.json()) as Doc }
}

beforeEach(() => {
  added = []
  held = new Set()
  existing = []
  jest.clearAllMocks()
})
afterAll(() => {
  if (RECORD) writeFileSync(FIXTURE_PATH, JSON.stringify(fixture, null, 2) + '\n')
})

describe('create-workspace contract fixture (the MCP tool calls)', () => {
  it.each(fixture.cases.map((c) => [c.name, c] as const))('%s', async (_name, c) => {
    const answer = await call(c.userId, c.request)
    expect(added).toHaveLength(answer.status === 200 ? 1 : 0)
    if (RECORD) {
      c.route = answer
      return
    }
    expect(answer).toEqual(c.route)
  })
})

describe('the internal workspace route', () => {
  it('words a held account as a coded refusal, not a failure the agent retries', async () => {
    held.add('u1')
    expect(await call('u1', { name: 'Brand' })).toEqual({
      status: 403,
      body: { error: 'account_under_review', message: 'This account is being reviewed and cannot create a workspace yet.' },
    })
    expect(added).toEqual([])
  })

  it('a held provision is a 200 with no workspace', async () => {
    held.add('u1')
    expect(await call('u1', { provision: true })).toEqual({
      status: 200,
      body: { held: true, workspaceId: null, adopted: false },
    })
  })

  it('the provision path takes the default name', async () => {
    expect(await call('u2', { provision: true })).toEqual({
      status: 200,
      body: { workspaceId: 'ws-new', name: 'My brand' },
    })
  })

  it('the provision path adopts a workspace the account is already in', async () => {
    existing = [{ id: 'ws-old', data: { name: 'Old', isActive: true } }]
    expect(await call('u2', { provision: true })).toEqual({
      status: 200,
      body: { workspaceId: 'ws-old', name: 'Old', adopted: true },
    })
    expect(added).toEqual([])
  })

  it('writes the one workspace shape', async () => {
    await call('u1', { name: 'Shape' })
    expect(added).toEqual([
      {
        name: 'Shape',
        ownerId: 'u1',
        members: ['u1'],
        isActive: true,
        brandVersion: 1,
        createdAt: '<now>',
        updatedAt: '<now>',
        settings: { socialMediaConnections: { x: false, linkedin: false, facebook: false, threads: false } },
      },
    ])
  })
})
