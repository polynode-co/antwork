/**
 * A7: `POST /api/v1/workspaces`, `PATCH /api/v1/workspaces/{id}` and
 * `GET /api/v1/workspaces/{id}/connect-urls`.
 *
 * The properties held here: every identity write bumps `brandVersion` (the
 * cache key MCP hosts invalidate on), the API refuses exactly what MCP
 * `update_workspace` refuses, another owner's workspace is a 404, a retried
 * create does not make a second workspace, and a connect link verifies as the
 * key owner on that workspace.
 */
import { POST as createRoute } from '@/app/api/v1/workspaces/route'
import { PATCH as patchRoute } from '@/app/api/v1/workspaces/[workspaceId]/route'
import { GET as connectRoute } from '@/app/api/v1/workspaces/[workspaceId]/connect-urls/route'
import { authenticateApiV1 } from '@/lib/api-v1/authenticate'
import { createWorkspaceForUser } from '@/lib/workspace-provisioning'
import { SignupHeldError } from '@/lib/signup-gate'
import { validateIdentity } from '@/lib/workspaces/update-workspace'
import { verifyMcpConnectToken } from '@/lib/mcp-connect-token'

jest.mock('@/lib/api-v1/authenticate', () => ({ authenticateApiV1: jest.fn() }))
jest.mock('@/lib/workspace-provisioning', () => ({ createWorkspaceForUser: jest.fn() }))

type Row = { id: string; data: Record<string, unknown> }
let docs: Record<string, Record<string, Record<string, unknown>>>
let queryRows: Record<string, Row[]>
let updates: Array<{ path: string; patch: Record<string, unknown> }>

jest.mock('firebase-admin/firestore', () => ({
  FieldValue: { increment: (n: number) => ({ __increment: n }) },
  Timestamp: {
    now: () => ({ __now: true }),
    fromDate: (d: Date) => ({ toDate: () => d }),
    fromMillis: (m: number) => ({ __millis: m }),
  },
}))
jest.mock('@/lib/firebase-admin', () => {
  const docRef = (name: string, id: string) => ({
    id,
    get: async () => ({ exists: !!docs[name]?.[id], data: () => docs[name]?.[id] }),
    update: async (patch: Record<string, unknown>) => {
      updates.push({ path: `${name}/${id}`, patch })
      docs[name] = docs[name] ?? {}
      const next = { ...(docs[name][id] ?? {}) }
      for (const [k, v] of Object.entries(patch)) {
        next[k] = v && typeof v === 'object' && '__increment' in v ? Number(next[k] ?? 0) + (v as { __increment: number }).__increment : v
      }
      docs[name][id] = next
    },
    delete: async () => {
      delete docs[name]?.[id]
    },
  })
  const query = (name: string) => {
    const q: Record<string, unknown> = {}
    q.where = () => q
    q.get = async () => ({ docs: (queryRows[name] ?? []).map((r) => ({ id: r.id, data: () => r.data })) })
    return q
  }
  const adminDb = {
    collection: (name: string) => ({ ...(query(name) as object), doc: (id: string) => docRef(name, id) }),
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        get: async (ref: { get: () => Promise<unknown> }) => ref.get(),
        set: (ref: { id: string }, data: Record<string, unknown>) => {
          docs.idempotency_keys = docs.idempotency_keys ?? {}
          docs.idempotency_keys[ref.id] = data
        },
      }),
  }
  return { getAdminDb: () => adminDb, adminDb }
})

const auth = authenticateApiV1 as jest.Mock
const create = createWorkspaceForUser as jest.Mock
const RATE = {
  allowed: true, limit: 10000, remaining: 9999,
  resetAt: new Date('2026-10-23T00:00:00Z'), retryAfterSeconds: 0, scope: 'ok' as const,
}

const post = (body: unknown, headers: Record<string, string> = {}) =>
  createRoute(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    { url: 'https://antwork.io/api/v1/workspaces', headers: new Headers(headers), json: async () => body } as any,
  )
const patch = (id: string, body: unknown) =>
  patchRoute(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    { url: `https://antwork.io/api/v1/workspaces/${id}`, headers: new Headers(), json: async () => body } as any,
    { params: Promise.resolve({ workspaceId: id }) },
  )
const connect = (id: string) =>
  connectRoute(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    { url: `https://antwork.io/api/v1/workspaces/${id}/connect-urls`, headers: new Headers() } as any,
    { params: Promise.resolve({ workspaceId: id }) },
  )
const json = async (res: Response) => ({ status: res.status, body: await res.json() })

const ORIGINAL_SECRET = process.env.MCP_CONNECT_SECRET
afterAll(() => {
  if (ORIGINAL_SECRET === undefined) delete process.env.MCP_CONNECT_SECRET
  else process.env.MCP_CONNECT_SECRET = ORIGINAL_SECRET
})

beforeEach(() => {
  jest.clearAllMocks()
  process.env.MCP_CONNECT_SECRET = 'test-secret'
  docs = {
    workspaces: {
      'ws-1': { ownerId: 'user-1', name: 'Mine', website: 'https://a.io/', brandVersion: 4 },
      'ws-other': { ownerId: 'user-2', name: 'Theirs' },
      'ws-new': { ownerId: 'user-1', name: 'Acme', website: 'https://acme.com/', brandVersion: 1 },
    },
  }
  queryRows = {}
  updates = []
  auth.mockResolvedValue({ ok: true, principal: { keyId: 'k1', ownerId: 'user-1', scopes: ['write'] }, rateLimit: RATE })
  create.mockResolvedValue({ workspaceId: 'ws-new', name: 'Acme' })
})

describe('authentication and scopes', () => {
  const routes: Array<[string, () => Promise<Response>, string]> = [
    ['create', () => post({ name: 'Acme' }), 'write'],
    ['update', () => patch('ws-1', { name: 'x' }), 'write'],
    ['connect-urls', () => connect('ws-1'), 'read'],
  ]
  it.each(routes)('%s answers what authentication refused (401)', async (_, call) => {
    auth.mockResolvedValue({ ok: false, response: new Response('{}', { status: 401 }) })
    expect((await call()).status).toBe(401)
    expect(create).not.toHaveBeenCalled()
    expect(updates).toEqual([])
  })
  it.each(routes)('%s asks for the %s scope', async (_, call, scope) => {
    await call()
    expect(auth.mock.calls[0][1]).toEqual({ scope })
  })
  it.each(routes)('%s carries the rate-limit headers', async (_, call) => {
    expect((await call()).headers.get('X-RateLimit-Remaining')).toBe('9999')
  })
})

describe('POST /api/v1/workspaces', () => {
  it('creates through createWorkspaceForUser and answers 201 with the workspace', async () => {
    const { status, body } = await json(await post({ name: '  Acme ', website: 'acme.com' }))
    expect(status).toBe(201)
    expect(create).toHaveBeenCalledWith({ userId: 'user-1', name: 'Acme', website: 'https://acme.com' })
    expect(body).toMatchObject({ object: 'workspace', id: 'ws-new', name: 'Acme', brandVersion: 1 })
  })

  it('creates once for a retried Idempotency-Key', async () => {
    const first = await json(await post({ name: 'Acme' }, { 'Idempotency-Key': 'k-1' }))
    const second = await json(await post({ name: 'Acme' }, { 'Idempotency-Key': 'k-1' }))
    expect(create).toHaveBeenCalledTimes(1)
    expect(second).toEqual(first)
  })

  it.each([
    [null, 'invalid_body'],
    [['Acme'], 'invalid_body'],
    [{ name: 'Acme', plan: 'pro' }, 'invalid_body'],
    [{}, 'invalid_name'],
    [{ name: '   ' }, 'invalid_name'],
    [{ name: 'x'.repeat(61) }, 'invalid_name'],
    [{ name: 'Acme', website: 'http://acme.com' }, 'invalid_website'],
  ])('refuses %j with %s', async (body, code) => {
    const { status, body: res } = await json(await post(body))
    expect(status).toBe(400)
    expect(res.error.code).toBe(code)
    expect(create).not.toHaveBeenCalled()
  })

  it('answers 403 account_under_review when the signup gate holds the account', async () => {
    create.mockRejectedValue(new SignupHeldError('disposable_email'))
    const { status, body } = await json(await post({ name: 'Acme' }))
    expect(status).toBe(403)
    expect(body.error).toMatchObject({ type: 'permission_error', code: 'account_under_review' })
  })
})

describe('PATCH /api/v1/workspaces/{id}', () => {
  it('writes only the fields sent, bumps brandVersion and stamps updatedAt', async () => {
    const { status, body } = await json(await patch('ws-1', { name: ' New name ', logoUrl: 'cdn.acme.com/logo.png' }))
    expect(status).toBe(200)
    expect(updates).toEqual([
      {
        path: 'workspaces/ws-1',
        patch: { name: 'New name', logoUrl: 'https://cdn.acme.com/logo.png', updatedAt: { __now: true }, brandVersion: { __increment: 1 } },
      },
    ])
    expect(body).toMatchObject({ name: 'New name', website: 'https://a.io/', brandVersion: 5 })
  })

  it('clears a website with "" or null', async () => {
    await patch('ws-1', { website: null })
    expect(updates[0].patch.website).toBe('')
  })

  it('answers 404, not 403, for someone else\'s workspace', async () => {
    const { status, body } = await json(await patch('ws-other', { name: 'Mine now' }))
    expect(status).toBe(404)
    expect(body.error.code).toBe('workspace_not_found')
    expect(updates).toEqual([])
  })

  it.each([
    [{}, 'invalid_body'],
    [{ ownerId: 'user-2' }, 'invalid_body'],
    [{ name: '' }, 'invalid_name'],
    [{ website: 'ftp://a.io' }, 'invalid_website'],
    [{ logoUrl: 'https://localhost/x.png' }, 'invalid_logo_url'],
    [{ logoUrl: 42 }, 'invalid_logo_url'],
  ])('refuses %j with %s', async (body, code) => {
    const { status, body: res } = await json(await patch('ws-1', body))
    expect(status).toBe(400)
    expect(res.error.code).toBe(code)
    expect(updates).toEqual([])
  })
})

describe('validateIdentity matches MCP update_workspace', () => {
  it.each([
    ['example.com', 'https://example.com'],
    [' https://a.io/x ', 'https://a.io/x'],
    ['', ''],
  ])('website %j becomes %j', (input, out) => {
    expect(validateIdentity({ website: input })).toEqual({ ok: true, updates: { website: out } })
  })

  it.each(['http://a.io', 'https://nodot', 'https://a.io.', `https://a.io/${'x'.repeat(2048)}`])('refuses %s', (input) => {
    expect(validateIdentity({ website: input }).ok).toBe(false)
  })
})

describe('GET /api/v1/workspaces/{id}/connect-urls', () => {
  it('returns a link per platform carrying a token that verifies as this owner on this workspace', async () => {
    // The active accounts (the shared builder's `isActive == true` query; this
    // mock answers it as given). Which accounts count is held in
    // internal-connect-urls.test.ts.
    queryRows.social_accounts = [{ id: 'a1', data: { workspaceId: 'ws-1', platform: 'linkedin', isActive: true } }]
    const { status, body } = await json(await connect('ws-1'))
    expect(status).toBe(200)
    expect(Object.keys(body.urls).sort()).toEqual(
      ['bluesky', 'discord', 'facebook', 'google_business', 'instagram', 'linkedin', 'mastodon', 'pinterest', 'slack', 'telegram', 'threads', 'tiktok', 'x', 'youtube'],
    )
    const url = new URL(body.urls.instagram)
    expect(url.pathname).toBe('/connect/instagram')
    expect(url.searchParams.get('workspaceId')).toBe('ws-1')
    expect(verifyMcpConnectToken(url.searchParams.get('mcpToken'))).toMatchObject({ uid: 'user-1', wid: 'ws-1' })
    expect(body.alreadyConnected).toEqual(['linkedin'])
    expect(body.notConnected).toContain('x')
    expect(body.requirements.instagram).toEqual(expect.any(String))
    expect(Date.parse(body.expiresAt) - Date.now()).toBeGreaterThan(14 * 60 * 1000)
  })

  it('answers 404 for someone else\'s workspace and mints nothing', async () => {
    const { status, body } = await json(await connect('ws-other'))
    expect(status).toBe(404)
    expect(body.error.code).toBe('workspace_not_found')
  })
})
