type Doc = Record<string, unknown>
const store: Record<string, Record<string, Doc>> = {}
let nextId = 0
function docRef(col: string, id: string) {
  return {
    id,
    get: async () => ({ exists: !!store[col]?.[id], id, data: () => store[col]?.[id], get: (f: string) => store[col]?.[id]?.[f] }),
    set: async (d: Doc) => { (store[col] ??= {})[id] = d },
    update: async (d: Doc) => { store[col][id] = { ...store[col][id], ...d } },
    delete: async () => { delete store[col][id] },
  }
}
function query(col: string, wheres: [string, unknown][] = []) {
  const docs = () => Object.entries(store[col] ?? {}).filter(([, d]) => wheres.every(([f, v]) => d[f] === v))
  return {
    where: (f: string, _op: string, v: unknown) => query(col, [...wheres, [f, v]]),
    orderBy: () => query(col, wheres),
    limit: () => query(col, wheres),
    get: async () => ({ size: docs().length, docs: docs().map(([id, d]) => ({ id, data: () => d })) }),
  }
}
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({ collection: (col: string) => ({ ...query(col), doc: (id?: string) => docRef(col, id ?? `wh${++nextId}`) }) }),
}))
const member = jest.fn(async (_u: string, _w: string) => true)
const allowed = jest.fn(async (_u: string, _w: string, _a: string) => true)
jest.mock('@/lib/workspace-access', () => ({
  isWorkspaceMember: (u: string, w: string) => member(u, w),
  canInWorkspace: (u: string, w: string, a: string) => allowed(u, w, a),
}))
const assertPublicUrl = jest.fn(async () => new URL('https://hooks.example.com'))
jest.mock('@/lib/ssrf-safe-fetch', () => ({ assertPublicUrl: (...a: unknown[]) => assertPublicUrl(...(a as [])) }))
const enqueue = jest.fn(async () => 1)
jest.mock('@/lib/webhooks/emit', () => ({
  buildWebhookEvent: (type: string) => ({ id: 'evt_t', type }),
  enqueueWebhookEvent: (...a: unknown[]) => enqueue(...(a as [])),
  forgetWebhookEndpoints: () => {},
}))

import { createWebhook, deleteWebhook, getWebhook, listWebhooks, sendTestWebhook, updateWebhook } from '@/lib/webhooks/endpoints'
import { openWebhookSecret } from '@/lib/webhooks/secret'

process.env.MCP_CONNECT_SECRET = 'test-secret'
const good = { url: 'https://hooks.example.com/in', events: ['post.published'] }

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k]
  store.workspaces = { ws1: { ownerId: 'owner' } }
  member.mockResolvedValue(true); allowed.mockResolvedValue(true); assertPublicUrl.mockClear()
})

describe('webhook endpoints engine', () => {
  it('creates one, returns the secret once, and stores it only sealed', async () => {
    const r = await createWebhook('u1', 'ws1', good, 'api')
    if (!r.ok) throw new Error(r.code)
    expect(r.secret).toMatch(/^whsec_/)
    const stored = Object.values(store.webhook_endpoints)[0]
    expect(JSON.stringify(stored)).not.toContain(r.secret)
    expect(openWebhookSecret(stored.secretSealed)).toBe(r.secret)
    expect(stored).toMatchObject({ ownerId: 'owner', workspaceId: 'ws1', status: 'active', createdVia: 'api' })
    expect(r.webhook).not.toHaveProperty('secretSealed')
  })

  it.each([
    [{ ...good, url: 'http://hooks.example.com' }, 'invalid_webhook_url'],
    [{ ...good, url: 'https://hooks.example.com:8443/x' }, 'invalid_webhook_url'],
    [{ ...good, url: 'nope' }, 'invalid_webhook_url'],
    [{ ...good, events: [] }, 'invalid_events'],
    [{ ...good, events: ['post.deleted'] }, 'invalid_events'],
    [{ ...good, description: 'x'.repeat(201) }, 'invalid_description'],
  ])('refuses %o with %s', async (input, code) => {
    const r = await createWebhook('u1', 'ws1', input, 'web')
    expect(r).toMatchObject({ ok: false, code })
  })

  it('refuses a URL whose host is private', async () => {
    assertPublicUrl.mockRejectedValueOnce(new Error('private') as never)
    expect(await createWebhook('u1', 'ws1', good, 'web')).toMatchObject({ ok: false, code: 'invalid_webhook_url' })
  })

  it('caps a workspace at five', async () => {
    for (let i = 0; i < 5; i++) expect((await createWebhook('u1', 'ws1', good, 'web')).ok).toBe(true)
    expect(await createWebhook('u1', 'ws1', good, 'web')).toMatchObject({ ok: false, code: 'webhook_limit' })
  })

  it('tells a stranger the workspace does not exist, and an editor it is forbidden', async () => {
    member.mockResolvedValueOnce(false)
    expect(await listWebhooks('x', 'ws1')).toMatchObject({ ok: false, code: 'workspace_not_found' })
    allowed.mockResolvedValueOnce(false)
    expect(await listWebhooks('editor', 'ws1')).toMatchObject({ ok: false, code: 'role_forbidden' })
  })

  it("answers not found for an endpoint in a workspace the caller cannot manage", async () => {
    const r = await createWebhook('u1', 'ws1', good, 'web')
    if (!r.ok) throw new Error(r.code)
    allowed.mockResolvedValue(false)
    for (const call of [getWebhook, deleteWebhook, sendTestWebhook]) {
      expect(await call('x', r.webhook.id)).toMatchObject({ ok: false, code: 'webhook_not_found' })
    }
    expect(store.webhook_endpoints[r.webhook.id]).toBeDefined()
  })

  it('switching back on resets the failure count', async () => {
    const r = await createWebhook('u1', 'ws1', good, 'web')
    if (!r.ok) throw new Error(r.code)
    store.webhook_endpoints[r.webhook.id] = { ...store.webhook_endpoints[r.webhook.id], status: 'disabled', disabledReason: 'consecutive_failures', consecutiveFailures: 20 }
    const u = await updateWebhook('u1', r.webhook.id, { status: 'active' })
    expect(u).toMatchObject({ ok: true, webhook: { status: 'active', consecutiveFailures: 0, disabledReason: null } })
    expect(await updateWebhook('u1', r.webhook.id, { status: 'paused' })).toMatchObject({ ok: false, code: 'invalid_status' })
  })

  it('queues a ping for a test', async () => {
    const r = await createWebhook('u1', 'ws1', good, 'web')
    if (!r.ok) throw new Error(r.code)
    expect(await sendTestWebhook('u1', r.webhook.id)).toEqual({ ok: true, eventId: 'evt_t' })
    expect(enqueue).toHaveBeenCalledWith([r.webhook.id], expect.objectContaining({ type: 'ping' }))
  })
})
