/**
 * `editWorkspace` (`src/lib/workspaces/update-workspace.ts`) behind the three
 * doors that edit a workspace:
 * - the internal `update-workspace` route, MCP `update_workspace` once
 *   `WORKSPACE_WRITES_VIA_NEXT` is on;
 * - `PATCH /api/workspace/[id]`, the web app (the browser no longer writes the
 *   document);
 * - `PATCH /api/v1/workspaces/{id}` (its settings fields; the identity is in
 *   `api-v1-workspaces-write.test.ts`).
 *
 * `test/fixtures/workspace-edit-contract.json` holds a workspace, the tool
 * calls, what the agent sends for each (`request`) and what its Python path
 * answers (`expected`), both written by
 * `agent-service/tests/mcp/test_workspace_writes_via_next.py`. `route` is what
 * this route answers for `request`, written here with
 * `WORKSPACE_EDIT_CONTRACT_WRITE=1`; the pytest feeds it to the tool with the
 * switch on and requires the switch-off result.
 */

import { readFileSync, writeFileSync } from 'fs'
import { join } from 'path'

type Doc = Record<string, unknown>
interface Case {
  name: string
  args: Doc
  request: Doc
  expected: Doc
  route?: { status: number; body: Doc }
}

const FIXTURE_PATH = join(process.cwd(), 'test/fixtures/workspace-edit-contract.json')
const fixture = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as {
  actorId: string
  workspaceId: string
  store: Record<string, Doc>
  cases: Case[]
}
const RECORD = process.env.WORKSPACE_EDIT_CONTRACT_WRITE === '1'

let store: Record<string, Doc>
let writes: Array<{ id: string; patch: Doc }>

jest.mock('firebase-admin/firestore', () => ({
  FieldValue: { increment: (n: number) => ({ __increment: n }) },
  Timestamp: { now: () => ({ __now: true }) },
}))
jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: jest.fn(async () => true) }))
jest.mock('@/lib/api-auth', () => ({ verifyAuth: jest.fn(async () => ({ userId: 'user-1' })) }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async (_e: unknown, _s: string, o: { body?: unknown } = {}) =>
    new Response(JSON.stringify(o.body ?? {}), { status: 500 }),
  ),
}))
jest.mock('@/lib/api-v1/authenticate', () => ({ authenticateApiV1: jest.fn() }))
jest.mock('@/lib/firebase-admin', () => {
  const docRef = (id: string) => ({
    get: async () => ({ exists: id in store, id, data: () => structuredClone(store[id]) }),
    update: async (patch: Doc) => {
      writes.push({ id, patch })
      const next = structuredClone(store[id])
      for (const [path, value] of Object.entries(patch)) {
        const keys = path.split('.')
        const leaf = keys.pop() as string
        let target = next
        for (const k of keys) target = (target[k] ??= {}) as Doc
        target[leaf] =
          value && typeof value === 'object' && '__increment' in value
            ? Number(target[leaf] ?? 0) + (value as { __increment: number }).__increment
            : value
      }
      store[id] = next
    },
  })
  const db = {
    collection: (name: string) => {
      if (name !== 'workspaces') throw new Error(`unexpected collection ${name}`)
      const q = { where: () => q, limit: () => q, get: async () => ({ docs: [] }) }
      return { ...q, doc: docRef }
    },
  }
  return { getAdminDb: () => db, adminDb: db }
})

import { POST as internalRoute } from '@/app/api/internal/workspace/[workspaceId]/update-workspace/route'
import { PATCH as webRoute } from '@/app/api/workspace/[workspaceId]/route'
import { PATCH as v1Route } from '@/app/api/v1/workspaces/[workspaceId]/route'
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth'
import { verifyAuth } from '@/lib/api-auth'
import { authenticateApiV1 } from '@/lib/api-v1/authenticate'
import { validateWorkspaceEdit, workspaceBlock } from '@/lib/workspaces/update-workspace'

const params = (workspaceId: string) => ({ params: Promise.resolve({ workspaceId }) })
const internal = (workspaceId: string, body: unknown) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  internalRoute({ json: async () => body } as any, params(workspaceId))
const web = (workspaceId: string, body: unknown) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  webRoute({ headers: new Headers(), json: async () => body } as any, params(workspaceId))
const v1 = (workspaceId: string, body: unknown) =>
  v1Route(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    { url: `https://antwork.io/api/v1/workspaces/${workspaceId}`, headers: new Headers(), json: async () => body } as any,
    params(workspaceId),
  )
const json = async (res: Response) => ({ status: res.status, body: (await res.json()) as Doc })

beforeEach(() => {
  jest.clearAllMocks()
  store = structuredClone(fixture.store)
  writes = []
})

afterAll(() => {
  if (RECORD) writeFileSync(FIXTURE_PATH, JSON.stringify(fixture, null, 2) + '\n')
})

describe('update-workspace contract fixture (the MCP tool calls)', () => {
  it.each(fixture.cases.map((c) => [c.name, c] as const))('%s', async (_name, c) => {
    const answer = await json(await internal(fixture.workspaceId, { actorId: fixture.actorId, ...c.request }))
    if (RECORD) {
      c.route = answer
      return
    }
    expect(answer).toEqual(c.route)
    // A refusal writes nothing; a success writes once and bumps brandVersion once.
    if (answer.status === 200) {
      expect(writes).toHaveLength(1)
      expect(writes[0].patch.brandVersion).toEqual({ __increment: 1 })
    } else {
      expect(writes).toEqual([])
    }
  })

  it('answers every success with the workspace the Python path re-read', () => {
    for (const c of fixture.cases) {
      if (c.expected.success) expect(c.route?.body.workspace).toEqual(c.expected.workspace)
    }
  })
})

describe('update-workspace route', () => {
  it('refuses a caller without the agent identity', async () => {
    ;(verifyGoogleOidcRequest as jest.Mock).mockResolvedValueOnce(false)
    expect((await internal('ws-1', { actorId: 'user-1', name: 'x' })).status).toBe(401)
  })

  it('refuses an actor who is not a member', async () => {
    expect((await internal('ws-1', { actorId: 'someone-else', name: 'x' })).status).toBe(403)
    expect(writes).toEqual([])
  })

  it('refuses a missing actor', async () => {
    expect(await json(await internal('ws-1', { name: 'x' }))).toMatchObject({
      status: 400,
      body: { error: 'invalid_arguments' },
    })
  })

  it('refuses an unknown timezone, which the Python path stored as given', async () => {
    expect(await json(await internal('ws-1', { actorId: 'user-1', timezone: 'Mars/Olympus' }))).toEqual({
      status: 400,
      body: {
        error: 'invalid_timezone',
        param: 'timezone',
        value: 'Mars/Olympus',
        message: '`timezone` must be an IANA timezone such as "Europe/Madrid".',
      },
    })
  })

  it('ignores fields it does not take', async () => {
    const answer = await json(await internal('ws-1', { actorId: 'user-1', name: 'Acme', ownerId: 'evil', members: [] }))
    expect(answer.status).toBe(200)
    expect(Object.keys(writes[0].patch).sort()).toEqual(['brandVersion', 'name', 'updatedAt'])
  })

  it('writes settings by path, so the other settings stay', async () => {
    await internal('ws-1', { actorId: 'user-1', timezone: 'Europe/Madrid' })
    expect(writes[0].patch).toMatchObject({ 'settings.defaultPostingSchedule.timezone': 'Europe/Madrid' })
    expect(store['ws-1'].settings).toEqual({
      defaultPostingSchedule: { timezone: 'Europe/Madrid', preferredTimes: ['10:00'] },
      tagOutboundLinks: false,
      other: 'kept',
    })
  })
})

describe('PATCH /api/workspace/[id] (the web app)', () => {
  it('saves through editWorkspace and answers the saved workspace', async () => {
    const answer = await json(await web('ws-1', { name: ' Acme ', website: 'acme.com', tagOutboundLinks: true }))
    expect(answer).toEqual({
      status: 200,
      body: {
        updatedFields: ['name', 'website', 'tagOutboundLinks'],
        workspace: workspaceBlock('ws-1', store['ws-1']),
      },
    })
    expect(store['ws-1']).toMatchObject({ name: 'Acme', website: 'https://acme.com', brandVersion: 8 })
  })

  it('clears a logo with an empty string', async () => {
    await web('ws-1', { logoUrl: '' })
    expect(store['ws-1'].logoUrl).toBe('')
  })

  it('refuses what MCP refuses, with the code the form branches on', async () => {
    expect(await json(await web('ws-1', { website: 'http://acme.com' }))).toEqual({
      status: 400,
      body: { error: '`website` must be an https:// URL, or empty to clear it.', code: 'invalid_website', param: 'website' },
    })
    expect(writes).toEqual([])
  })

  it('answers 401 without a valid token and 403 to a non-member', async () => {
    ;(verifyAuth as jest.Mock).mockRejectedValueOnce(new Error('bad token'))
    expect((await web('ws-1', { name: 'x' })).status).toBe(401)
    ;(verifyAuth as jest.Mock).mockResolvedValueOnce({ userId: 'someone-else' })
    expect((await web('ws-1', { name: 'x' })).status).toBe(403)
    expect(writes).toEqual([])
  })

  it('refuses a body that is not an object', async () => {
    expect((await web('ws-1', ['name'])).status).toBe(400)
  })
})

describe('PATCH /api/v1/workspaces/{id} settings', () => {
  beforeEach(() => {
    ;(authenticateApiV1 as jest.Mock).mockResolvedValue({
      ok: true,
      principal: { keyId: 'k1', ownerId: 'user-1', scopes: ['write'] },
      rateLimit: { allowed: true, limit: 10000, remaining: 9999, resetAt: new Date('2026-10-24T00:00:00Z'), retryAfterSeconds: 0, scope: 'ok' },
    })
  })

  it('takes timezone, preferredTimes and tagOutboundLinks', async () => {
    const answer = await json(await v1('ws-1', { timezone: 'America/New_York', preferredTimes: ['08:30'], tagOutboundLinks: true }))
    expect(answer.status).toBe(200)
    expect(answer.body).toMatchObject({
      object: 'workspace',
      timezone: 'America/New_York',
      preferredTimes: ['08:30'],
      tagOutboundLinks: true,
      brandVersion: 8,
    })
  })

  it.each([
    [{ timezone: 'Mars/Olympus' }, 'invalid_timezone', 'timezone'],
    [{ timezone: null }, 'invalid_timezone', 'timezone'],
    [{ preferredTimes: '09:00' }, 'invalid_preferred_times', 'preferredTimes'],
    [{ preferredTimes: ['9am'] }, 'invalid_preferred_times', 'preferredTimes'],
    [{ tagOutboundLinks: 'yes' }, 'invalid_tag_outbound_links', 'tagOutboundLinks'],
  ])('refuses %j', async (body, code, param) => {
    const answer = await json(await v1('ws-1', body))
    expect(answer.status).toBe(400)
    expect(answer.body).toMatchObject({ error: { code, param } })
    expect(writes).toEqual([])
  })

  it('still answers an empty body with invalid_body', async () => {
    expect((await json(await v1('ws-1', {}))).body).toMatchObject({ error: { code: 'invalid_body' } })
  })
})

describe('validateWorkspaceEdit', () => {
  it('names updated fields in MCP order', () => {
    const edit = validateWorkspaceEdit({ tagOutboundLinks: false, timezone: 'UTC', name: 'A', logoUrl: '' })
    expect(edit).toMatchObject({ ok: true, updatedFields: ['name', 'logoUrl', 'timezone', 'tagOutboundLinks'] })
  })

  it('counts a name in characters, not UTF-16 units', () => {
    expect(validateWorkspaceEdit({ name: '🐝'.repeat(60) }).ok).toBe(true)
    expect(validateWorkspaceEdit({ name: '🐝'.repeat(61) })).toMatchObject({ ok: false, reason: 'too_long' })
  })
})
