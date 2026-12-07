/**
 * Settings → Connected apps: `DELETE /api/user/mcp-clients/[clientId]` ends
 * the signed-in user's grant for one AI client (polynode-co/antwork.io#3755).
 *
 * Pinned here: only the caller's own token documents are ever written, another
 * user's grant on the same client or a client the caller never connected
 * answers 404 and changes nothing, every unexpired token of the grant is ended
 * (rotated predecessors too, with no link left to revive them), and neither
 * answer carries a token or the hash a token is stored under.
 */

type Doc = Record<string, unknown>
interface TokenDoc {
  id: string
  data: Doc
}

const DELETE = Symbol('FieldValue.delete')
const tokens: TokenDoc[] = []
const clients: Record<string, Doc> = {}
const writes: Array<{ collection: string; id: string; data: Doc }> = []
let signedIn = 'user-1'
const captured: Array<{ user: string; event: string; props: Doc }> = []

const ts = (iso: string) => ({ toDate: () => new Date(iso) })
const FUTURE = ts('2099-01-01T00:00:00Z')
const PAST = ts('2020-01-01T00:00:00Z')

function apply(target: Doc, data: Doc) {
  for (const [k, v] of Object.entries(data)) {
    if (v === DELETE) delete target[k]
    else target[k] = v
  }
}

jest.mock('firebase-admin/firestore', () => ({ FieldValue: { delete: () => DELETE } }))
jest.mock('@/lib/firebase-admin', () => {
  const tokenRef = (t: TokenDoc) => ({ collection: 'oauth_refresh_tokens', id: t.id, doc: t })
  const db = {
    collection: (name: string) => ({
      where: (field: string, _op: string, value: string) => ({
        get: async () => ({
          docs: (name === 'oauth_refresh_tokens' ? tokens : [])
            .filter((t) => t.data[field] === value)
            .map((t) => ({ id: t.id, ref: tokenRef(t), data: () => ({ ...t.data }) })),
        }),
      }),
      doc: (id: string) => ({
        id,
        get: async () => ({ id, exists: name === 'oauth_clients' && id in clients, data: () => clients[id] }),
        update: async (data: Doc) => {
          writes.push({ collection: name, id, data })
          if (name === 'oauth_clients') apply(clients[id], data)
        },
      }),
    }),
    getAll: async (...refs: Array<{ id: string }>) =>
      refs.map((ref) => ({ id: ref.id, exists: ref.id in clients, data: () => clients[ref.id] })),
    batch: () => {
      const queued: Array<() => void> = []
      return {
        update: (ref: { collection: string; id: string; doc: TokenDoc }, data: Doc) => {
          queued.push(() => {
            writes.push({ collection: ref.collection, id: ref.id, data })
            apply(ref.doc.data, data)
          })
        },
        commit: async () => queued.forEach((fn) => fn()),
      }
    },
  }
  return { adminDb: db }
})
jest.mock('@/lib/api-auth', () => ({ verifyAuthOrRespond: jest.fn(async () => ({ userId: signedIn })) }))
jest.mock('@/lib/api-error', () => ({ serverErrorResponse: jest.fn((e: unknown) => { throw e }) }))
jest.mock('@/lib/server-analytics', () => ({
  captureServer: jest.fn(async (user: string, event: string, props: Doc) => {
    captured.push({ user, event, props })
  }),
}))

import { DELETE as revokeRoute } from '@/app/api/user/mcp-clients/[clientId]/route'
import { GET } from '@/app/api/user/mcp-clients/route'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const req = { headers: new Headers() } as any
const revoke = (clientId: string) => revokeRoute(req, { params: Promise.resolve({ clientId }) })

function grant(id: string, user: string, client: string, extra: Doc = {}) {
  tokens.push({ id, data: { user_id: user, client_id: client, scope: 'read write', expires_at: FUTURE, created_at: ts('2026-12-01T00:00:00Z'), ...extra } })
}
const token = (id: string) => tokens.find((t) => t.id === id)!.data

beforeEach(() => {
  tokens.length = 0
  writes.length = 0
  captured.length = 0
  signedIn = 'user-1'
  for (const k of Object.keys(clients)) delete clients[k]
})

describe('DELETE /api/user/mcp-clients/[clientId]', () => {
  it('ends every unexpired token of the grant, rotated ones included, and leaves no link to revive', async () => {
    const rotatedAt = ts('2026-12-02T00:00:00Z')
    grant('hash-old', 'user-1', 'c1', { revoked_at: rotatedAt, rotated_to: 'hash-head' })
    grant('hash-head', 'user-1', 'c1')
    grant('hash-expired', 'user-1', 'c1', { expires_at: PAST })
    clients.c1 = { client_name: 'Claude', last_active_user_id: 'user-1' }

    const res = await revoke('c1')

    expect(res.status).toBe(200)
    for (const id of ['hash-old', 'hash-head']) {
      expect(token(id).disconnected_at).toBeInstanceOf(Date)
      expect(token(id).revoked_at).toBeTruthy()
      expect(token(id).rotated_to).toBeUndefined()
    }
    // When rotation retired it stays as it was.
    expect(token('hash-old').revoked_at).toBe(rotatedAt)
    // An expired token is already dead: not written.
    expect(token('hash-expired').disconnected_at).toBeUndefined()
    expect(clients.c1.last_active_user_id).toBeUndefined()
    expect(captured).toEqual([{ user: 'user-1', event: 'ai_client_disconnected', props: { client_id: 'c1', via: 'settings' } }])
  })

  it('refuses another user’s grant on the same client and writes nothing of theirs', async () => {
    grant('mine', 'user-1', 'shared')
    grant('theirs', 'user-2', 'shared')
    clients.shared = { client_name: 'ChatGPT', last_active_user_id: 'user-2' }

    expect((await revoke('shared')).status).toBe(200)

    expect(token('theirs')).not.toHaveProperty('disconnected_at')
    expect(token('theirs')).not.toHaveProperty('revoked_at')
    expect(writes.map((w) => w.id)).not.toContain('theirs')
    // Their "last used by" stamp is theirs.
    expect(clients.shared.last_active_user_id).toBe('user-2')
  })

  it('answers 404 for a client only another user is connected to, and changes nothing', async () => {
    grant('theirs', 'user-2', 'their-client')
    clients['their-client'] = { client_name: 'Cursor', last_active_user_id: 'user-2' }

    const res = await revoke('their-client')

    expect(res.status).toBe(404)
    expect(writes).toEqual([])
    expect(captured).toEqual([])
    // The same answer as a client that does not exist at all.
    expect((await revoke('no-such-client')).status).toBe(404)
  })

  it('answers 404 for a grant already ended, and for a malformed id', async () => {
    grant('done', 'user-1', 'c1', { revoked_at: ts('2026-12-02T00:00:00Z') })
    expect((await revoke('c1')).status).toBe(404)
    expect((await revoke('a/b')).status).toBe(404)
    expect(writes).toEqual([])
  })

  it('never answers with a token or the hash it is stored under', async () => {
    grant('secret-hash-1', 'user-1', 'c1', { rotated_to: 'secret-hash-2', revoked_at: ts('2026-12-02T00:00:00Z') })
    grant('secret-hash-2', 'user-1', 'c1')
    clients.c1 = { client_name: 'Claude', last_active_user_id: 'user-1' }

    const listed = JSON.stringify(await (await GET(req)).json())
    const revoked = JSON.stringify(await (await revoke('c1')).json())

    for (const body of [listed, revoked]) {
      expect(body).not.toContain('secret-hash')
      expect(body).not.toMatch(/token|scope|rotated/i)
    }
    expect(JSON.parse(listed).clients.map((c: Doc) => c.clientId)).toEqual(['c1'])
    // And once revoked, it is gone from the list.
    expect(JSON.parse(JSON.stringify(await (await GET(req)).json())).clients).toEqual([])
  })
})
