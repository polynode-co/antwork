/**
 * `setDefaultWorkspace` (`src/lib/workspaces/default-workspace.ts`) behind the
 * internal `user/[userId]/default-workspace` route: MCP `set_default_workspace`
 * and the agent's auto-promotion.
 *
 * `test/fixtures/default-workspace-contract.json` holds a store and the calls.
 * `userAfter` is the user document the old Python write left; this requires
 * the route to leave the same one. `route` (the answer) and `routeUserAfter`
 * are written here with `DEFAULT_WORKSPACE_CONTRACT_WRITE=1`; the pytest
 * (`agent-service/tests/mcp/test_default_workspace_via_next.py`) requires the
 * tool fed `route` to answer what the Python did.
 */

import { readFileSync, writeFileSync } from 'fs'
import { join } from 'path'

type Doc = Record<string, unknown>
interface Case {
  name: string
  userId: string
  request: { workspaceId: string | null; onlyIfUnset: boolean } | null
  userAfter: Doc | null
  route?: { status: number; body: Doc }
  routeUserAfter?: Doc | null
}

const FIXTURE_PATH = join(process.cwd(), 'test/fixtures/default-workspace-contract.json')
const fixture = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as {
  store: Record<string, Record<string, Doc>>
  cases: Case[]
}
const RECORD = process.env.DEFAULT_WORKSPACE_CONTRACT_WRITE === '1'
const DELETE = Symbol('delete')

let store: Record<string, Record<string, Doc>>

jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: jest.fn(async () => true) }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async (_e: unknown, _s: string, o: { body?: unknown } = {}) =>
    new Response(JSON.stringify(o.body ?? {}), { status: 500 }),
  ),
}))
jest.mock('firebase-admin/firestore', () => ({
  FieldValue: { delete: () => DELETE, serverTimestamp: () => '<now>' },
}))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (coll: string) => ({
      where: (field: string, op: string, value: unknown) => ({
        get: async () => {
          if (op !== 'array-contains') throw new Error(`op ${op}`)
          const docs = store[coll] ?? {}
          return {
            docs: Object.keys(docs)
              .sort()
              .filter((id) => ((docs[id][field] as unknown[] | undefined) ?? []).includes(value))
              .map((id) => ({ id, data: () => docs[id] })),
          }
        },
      }),
      doc: (id: string) => ({
        get: async () => ({ id, exists: id in (store[coll] ?? {}), data: () => store[coll]?.[id] }),
        set: async (data: Doc, opts: { merge?: boolean }) => {
          if (!opts?.merge) throw new Error('expected a merge write')
          const docs = (store[coll] ??= {})
          const doc = (docs[id] ??= {})
          for (const [k, v] of Object.entries(data)) {
            if (v === DELETE) delete doc[k]
            else doc[k] = v
          }
        },
      }),
    }),
  }),
}))

import { POST } from '@/app/api/internal/user/[userId]/default-workspace/route'
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth'

const call = async (userId: string, body: unknown) => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const res = await POST({ json: async () => body } as any, { params: Promise.resolve({ userId }) })
  return { status: res.status, body: (await res.json()) as Doc }
}

beforeEach(() => {
  store = structuredClone(fixture.store)
})
afterAll(() => {
  if (RECORD) writeFileSync(FIXTURE_PATH, JSON.stringify(fixture, null, 2) + '\n')
})

const routed = fixture.cases.filter((c) => c.request !== null)

describe('default-workspace contract fixture (the MCP tool calls)', () => {
  it.each(routed.map((c) => [c.name, c] as const))('%s', async (_name, c) => {
    const answer = await call(c.userId, c.request)
    const after = store.users?.[c.userId] ?? null
    // The document the Python write left, whatever else is recorded.
    expect(after).toEqual(c.userAfter)
    if (RECORD) {
      c.route = answer
      c.routeUserAfter = after
      return
    }
    expect(answer).toEqual(c.route)
    expect(after).toEqual(c.routeUserAfter)
  })
})

describe('default-workspace route', () => {
  it('refuses a caller without the agent identity', async () => {
    ;(verifyGoogleOidcRequest as jest.Mock).mockResolvedValueOnce(false)
    expect((await call('u1', { workspaceId: 'ws-b' })).status).toBe(401)
    expect(store).toEqual(fixture.store)
  })

  it('refuses a workspace the user is not in, and a soft-deleted one, without writing', async () => {
    for (const workspaceId of ['ws-d', 'ws-c', 'nope']) {
      expect(await call('u1', { workspaceId })).toEqual({
        status: 404,
        body: { error: 'workspace_not_found', message: 'Workspace not found or access denied.' },
      })
    }
    expect(store).toEqual(fixture.store)
  })

  it('onlyIfUnset leaves an existing default alone', async () => {
    expect(await call('u1', { workspaceId: 'ws-b', onlyIfUnset: true })).toEqual({
      status: 200,
      body: { cleared: false, changed: false, workspaceId: 'ws-a' },
    })
    expect(store).toEqual(fixture.store)
  })

  it('refuses a workspaceId that is not a string or null', async () => {
    expect((await call('u1', { workspaceId: 7 })).status).toBe(400)
    expect((await call('u1', null)).status).toBe(400)
    expect(store).toEqual(fixture.store)
  })
})
