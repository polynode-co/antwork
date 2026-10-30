/**
 * Client links (`lib/client-links/client-links.ts`): the token is stored only
 * as a hash and a sealed copy, a link resolves only while it is live, scoped
 * and its owner is on Agency, and only owners and admins on Agency manage
 * them. Run against a small in-memory Firestore.
 */

type Doc = Record<string, unknown>
const store: Record<string, Record<string, Doc>> = {}
let seq = 0

jest.mock('firebase-admin/firestore', () => ({
  Timestamp: {
    now: () => ts(Date.now()),
    fromMillis: (ms: number) => ts(ms),
  },
}))

function ts(ms: number) {
  return { toMillis: () => ms, toDate: () => new Date(ms) }
}

function docRef(collection: string, id: string) {
  return {
    id,
    get: async () => snap(collection, id),
    update: async (patch: Doc) => void Object.assign(store[collection][id], patch),
  }
}
function snap(collection: string, id: string) {
  const data = store[collection]?.[id]
  return { id, exists: !!data, ref: docRef(collection, id), data: () => data }
}
function query(collection: string, filters: Array<[string, unknown]>, limit = Infinity) {
  return {
    where: (field: string, _op: string, value: unknown) => query(collection, [...filters, [field, value]], limit),
    limit: (n: number) => query(collection, filters, n),
    get: async () => {
      const docs = Object.keys(store[collection] ?? {})
        .filter((id) => filters.every(([f, v]) => store[collection][id][f] === v))
        .slice(0, limit)
        .map((id) => snap(collection, id))
      return { empty: docs.length === 0, size: docs.length, docs }
    },
  }
}

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => ({
      ...query(name, []),
      doc: (id: string) => docRef(name, id),
      add: async (data: Doc) => {
        const id = `link${++seq}`
        ;(store[name] ??= {})[id] = { ...data }
        return { id }
      },
    }),
  }),
}))

let agency = true
jest.mock('@/lib/billing/agency-features', () => ({
  hasFeature: async (_owner: string, feature: string) => agency && ['clientLinks', 'roles'].includes(feature),
}))
jest.mock('@/lib/workspace-access', () => ({
  canInWorkspace: async (uid: string, wid: string, action: string) => {
    const data = store.workspaces?.[wid]
    if (!data) return false
    if (data.ownerId === uid) return true
    const role = (data.memberRoles as Record<string, string> | undefined)?.[uid]
    return action === 'manage_client_links' && role === 'admin'
  },
}))

import {
  CLIENT_LINK_TTL_DAYS,
  clientLinkUrlFor,
  createClientLink,
  hashClientLinkToken,
  listClientLinks,
  openClientLinkToken,
  recordClientLinkOpen,
  resolveClientLinkToken,
  revokeClientLink,
  sealClientLinkToken,
} from '@/lib/client-links/client-links'

const tokenOf = (url: string) => url.split('/client/')[1]

beforeEach(() => {
  agency = true
  process.env.MCP_CONNECT_SECRET = 'test-secret'
  for (const key of Object.keys(store)) delete store[key]
  store.workspaces = {
    ws1: { ownerId: 'owner', members: ['owner', 'admin', 'editor'], memberRoles: { admin: 'admin', editor: 'editor' }, name: 'Nighthawk' },
    ws2: { ownerId: 'other', members: ['other'], name: 'Other' },
  }
})

describe('creating a link', () => {
  it('stores the hash and a sealed token, never the token', async () => {
    const created = await createClientLink({ workspaceId: 'ws1', actorId: 'admin', clientName: ' Maria ', clientEmail: 'Maria@Nighthawk.example' })
    if (!created.ok) throw new Error(created.code)
    const token = tokenOf(created.url)
    expect(token).toMatch(/^[A-Za-z0-9_-]{40,}$/)
    const doc = store.client_links[created.link.id]
    expect(doc.tokenHash).toBe(hashClientLinkToken(token))
    expect(JSON.stringify(doc)).not.toContain(token)
    expect(openClientLinkToken(doc.tokenCipher)).toBe(token)
    expect(created.link).toMatchObject({ clientName: 'Maria', clientEmail: 'maria@nighthawk.example', scopes: ['review', 'connect'] })
    const days = ((doc.expiresAt as { toMillis: () => number }).toMillis() - Date.now()) / 86_400_000
    expect(Math.round(days)).toBe(CLIENT_LINK_TTL_DAYS)
  })

  it('refuses an editor, a non-member, and a workspace whose owner is not on Agency', async () => {
    expect(await createClientLink({ workspaceId: 'ws1', actorId: 'editor', clientName: 'Maria' })).toEqual({ ok: false, code: 'forbidden' })
    expect(await createClientLink({ workspaceId: 'ws1', actorId: 'stranger', clientName: 'Maria' })).toEqual({ ok: false, code: 'not_found' })
    agency = false
    expect(await createClientLink({ workspaceId: 'ws1', actorId: 'owner', clientName: 'Maria' })).toEqual({
      ok: false,
      code: 'client_links_require_agency',
    })
  })

  it('checks the name, the email and the scopes', async () => {
    expect(await createClientLink({ workspaceId: 'ws1', actorId: 'owner', clientName: '  ' })).toEqual({ ok: false, code: 'invalid_name' })
    expect(await createClientLink({ workspaceId: 'ws1', actorId: 'owner', clientName: 'M', clientEmail: 'nope' })).toEqual({ ok: false, code: 'invalid_email' })
    expect(await createClientLink({ workspaceId: 'ws1', actorId: 'owner', clientName: 'M', scopes: ['admin'] })).toEqual({ ok: false, code: 'invalid_scopes' })
    const reviewOnly = await createClientLink({ workspaceId: 'ws1', actorId: 'owner', clientName: 'M', scopes: ['review'] })
    expect(reviewOnly.ok && reviewOnly.link.scopes).toEqual(['review'])
  })

  it('fails closed without the secret that seals the token', async () => {
    delete process.env.MCP_CONNECT_SECRET
    expect(await createClientLink({ workspaceId: 'ws1', actorId: 'owner', clientName: 'M' })).toEqual({ ok: false, code: 'unconfigured' })
  })
})

describe('sealing', () => {
  it('opens only what this secret sealed', () => {
    const sealed = sealClientLinkToken('a-token-of-some-length')!
    expect(openClientLinkToken(sealed)).toBe('a-token-of-some-length')
    process.env.MCP_CONNECT_SECRET = 'another-secret'
    expect(openClientLinkToken(sealed)).toBeNull()
    expect(openClientLinkToken('garbage')).toBeNull()
  })
})

describe('resolving a token', () => {
  async function make(scopes?: string[]) {
    const created = await createClientLink({ workspaceId: 'ws1', actorId: 'owner', clientName: 'Maria', scopes })
    if (!created.ok) throw new Error(created.code)
    return { id: created.link.id, token: tokenOf(created.url) }
  }

  it('resolves a live link to its workspace and owner', async () => {
    const { id, token } = await make()
    expect(await resolveClientLinkToken(token)).toMatchObject({ id, workspaceId: 'ws1', ownerId: 'owner', clientName: 'Maria' })
    expect(await resolveClientLinkToken(token, 'connect')).not.toBeNull()
  })

  it('rejects an unknown token, a revoked link and an expired one', async () => {
    const { id, token } = await make()
    expect(await resolveClientLinkToken('x'.repeat(43))).toBeNull()
    expect(await resolveClientLinkToken(42)).toBeNull()

    store.client_links[id].expiresAt = ts(Date.now() - 1)
    expect(await resolveClientLinkToken(token)).toBeNull()

    store.client_links[id].expiresAt = ts(Date.now() + 86_400_000)
    expect(await revokeClientLink('ws1', 'admin', id)).toEqual({ ok: true })
    expect(await resolveClientLinkToken(token)).toBeNull()
  })

  it('rejects a link once the owner loses the feature, and again accepts it when they are back', async () => {
    const { token } = await make()
    agency = false
    expect(await resolveClientLinkToken(token)).toBeNull()
    agency = true
    expect(await resolveClientLinkToken(token)).not.toBeNull()
  })

  it('rejects a scope the link does not have, and a deleted workspace', async () => {
    const { token } = await make(['review'])
    expect(await resolveClientLinkToken(token, 'connect')).toBeNull()
    expect(await resolveClientLinkToken(token, 'review')).not.toBeNull()
    store.workspaces.ws1.deletedAt = new Date()
    expect(await resolveClientLinkToken(token, 'review')).toBeNull()
  })

  it('stamps an open at most once per window', async () => {
    const { token } = await make()
    const link = (await resolveClientLinkToken(token))!
    expect(await recordClientLinkOpen(link)).toBe(true)
    const again = (await resolveClientLinkToken(token))!
    expect(again.lastOpenedAt).not.toBeNull()
    expect(await recordClientLinkOpen(again)).toBe(false)
  })
})

describe('managing links', () => {
  it('lists live links for admins, copies the same URL, and hides revoked ones', async () => {
    const created = await createClientLink({ workspaceId: 'ws1', actorId: 'owner', clientName: 'Maria' })
    if (!created.ok) throw new Error(created.code)
    const copied = await clientLinkUrlFor('ws1', 'admin', created.link.id)
    expect(copied).toEqual({ ok: true, url: created.url })

    expect((await listClientLinks('ws1', 'admin')) as { links: unknown[] }).toMatchObject({ ok: true, links: [{ id: created.link.id }] })
    expect(await listClientLinks('ws1', 'editor')).toEqual({ ok: false, code: 'forbidden' })

    await revokeClientLink('ws1', 'owner', created.link.id)
    expect(await listClientLinks('ws1', 'owner')).toEqual({ ok: true, links: [] })
    expect(await clientLinkUrlFor('ws1', 'owner', created.link.id)).toEqual({ ok: false, code: 'not_found' })
  })

  it("will not touch another workspace's link", async () => {
    const created = await createClientLink({ workspaceId: 'ws1', actorId: 'owner', clientName: 'Maria' })
    if (!created.ok) throw new Error(created.code)
    expect(await revokeClientLink('ws2', 'other', created.link.id)).toEqual({ ok: false, code: 'not_found' })
    expect(store.client_links[created.link.id].revokedAt).toBeNull()
  })

  it('does not copy an expired link', async () => {
    const created = await createClientLink({ workspaceId: 'ws1', actorId: 'owner', clientName: 'Maria' })
    if (!created.ok) throw new Error(created.code)
    store.client_links[created.link.id].expiresAt = ts(Date.now() - 1)
    expect(await clientLinkUrlFor('ws1', 'owner', created.link.id)).toEqual({ ok: false, code: 'expired' })
  })
})
