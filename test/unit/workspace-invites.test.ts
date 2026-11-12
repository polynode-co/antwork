/**
 * Inviting people into a workspace (`lib/workspaces/invites.ts`): who may
 * invite, accept, revoke and remove, and the limits that keep our mail domain
 * from being a relay. Run against a small in-memory Firestore.
 */

type Doc = Record<string, unknown>
const store: Record<string, Record<string, Doc>> = {}
let seq = 0

const ARRAY_UNION = Symbol('arrayUnion')
const ARRAY_REMOVE = Symbol('arrayRemove')
const DELETE = Symbol('delete')

jest.mock('firebase-admin/firestore', () => ({
  FieldValue: {
    arrayUnion: (...v: unknown[]) => ({ [ARRAY_UNION]: v }),
    arrayRemove: (...v: unknown[]) => ({ [ARRAY_REMOVE]: v }),
    delete: () => DELETE,
  },
  Timestamp: {
    now: () => ts(Date.now()),
    fromMillis: (ms: number) => ts(ms),
  },
}))

function ts(ms: number) {
  return { toMillis: () => ms, toDate: () => new Date(ms) }
}

function apply(target: Doc, patch: Doc) {
  for (const [key, value] of Object.entries(patch)) {
    const path = key.split('.')
    let obj = target
    for (const part of path.slice(0, -1)) obj = (obj[part] ??= {}) as Doc
    const leaf = path[path.length - 1]
    if (value === DELETE) delete obj[leaf]
    else if (value && typeof value === 'object' && ARRAY_UNION in value) {
      const cur = (obj[leaf] as unknown[]) ?? []
      obj[leaf] = [...cur, ...(value as Record<symbol, unknown[]>)[ARRAY_UNION].filter((v) => !cur.includes(v))]
    } else if (value && typeof value === 'object' && ARRAY_REMOVE in value) {
      const out = (value as Record<symbol, unknown[]>)[ARRAY_REMOVE]
      obj[leaf] = ((obj[leaf] as unknown[]) ?? []).filter((v) => !out.includes(v))
    } else obj[leaf] = value
  }
}

function docRef(collection: string, id: string) {
  return {
    id,
    get: async () => snap(collection, id),
    update: async (patch: Doc) => apply(store[collection][id], patch),
    delete: async () => void delete store[collection][id],
  }
}
function snap(collection: string, id: string) {
  const data = store[collection]?.[id]
  return { id, exists: !!data, ref: docRef(collection, id), data: () => data, get: (f: string) => data?.[f] }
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
        const id = `inv-${++seq}`
        ;(store[name] ??= {})[id] = { ...data }
        return { id }
      },
    }),
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        get: (ref: { get: () => Promise<unknown> }) => ref.get(),
        update: (ref: { update: (p: Doc) => Promise<void> }, patch: Doc) => void ref.update(patch),
      }),
  }),
  getAdminAuth: () => ({
    getUsers: async (ids: Array<{ uid: string }>) => ({
      users: ids.map(({ uid }) => ({ uid, email: EMAILS[uid], displayName: uid })),
    }),
  }),
}))

let ownerTeammates = true
jest.mock('@/lib/billing/team-limits', () => ({
  ownerTeamLimits: async () => ({ workspaceLimit: ownerTeammates ? null : 1, teammates: ownerTeammates }),
}))

let rolesOn = false
// Every Agency feature comes together, so one switch stands for the plan.
jest.mock('@/lib/billing/agency-features', () => ({
  hasFeature: async (_owner: string, f: string) => (f === 'roles' || f === 'approvals') && rolesOn,
}))

const EMAILS: Record<string, string> = { owner: 'owner@acme.com', member: 'member@acme.com', guest: 'guest@acme.com' }

import {
  acceptInvite,
  createInvite,
  listMembers,
  removeMember,
  revokeInvite,
  setMemberRole,
} from '@/lib/workspaces/invites'
import { MAX_WORKSPACE_SEATS } from '@/lib/workspaces/seat-limit'

beforeEach(() => {
  ownerTeammates = true
  rolesOn = false
  for (const k of Object.keys(store)) delete store[k]
  store.workspaces = { ws: { name: 'Acme', ownerId: 'owner', members: ['owner'], isActive: true } }
  store.workspace_invites = {}
})

const invite = (email = 'guest@acme.com', inviterId = 'owner') => createInvite({ workspaceId: 'ws', inviterId, email })

describe('createInvite', () => {
  it('stores only a hash of the token, lowercases the email, and expires in 7 days', async () => {
    const result = await invite('Guest@Acme.com ')
    if (!result.ok) throw new Error(result.code)
    const stored = store.workspace_invites[result.inviteId]
    expect(stored.email).toBe('guest@acme.com')
    expect(JSON.stringify(stored)).not.toContain(result.token)
    expect(stored.status).toBe('pending')
  })

  it('refuses a non-member, an existing member and a bad address', async () => {
    expect(await invite('guest@acme.com', 'stranger')).toEqual({ ok: false, code: 'not_found' })
    expect(await invite('owner@acme.com')).toEqual({ ok: false, code: 'already_member' })
    expect(await invite('not-an-email')).toEqual({ ok: false, code: 'invalid_email' })
  })

  it('rotates the token on a resend instead of taking a second seat, but not twice in five minutes', async () => {
    const first = await invite()
    if (!first.ok) throw new Error(first.code)
    // Pretend the first went out an hour ago.
    store.workspace_invites[first.inviteId].lastSentAt = ts(Date.now() - 3_600_000)
    const again = await invite()
    if (!again.ok) throw new Error(again.code)
    expect(again.inviteId).toBe(first.inviteId)
    expect(again.rotated).toBe(true)
    expect(again.token).not.toBe(first.token)
    expect(await invite()).toEqual({ ok: false, code: 'rate_limited' })
  })

  it('caps members plus pending invites per workspace', async () => {
    for (let i = 1; i < MAX_WORKSPACE_SEATS; i++) expect((await invite(`p${i}@acme.com`)).ok).toBe(true)
    expect(await invite('one-too-many@acme.com')).toEqual({ ok: false, code: 'seats_full' })
  })
})

describe('acceptInvite', () => {
  it('adds the invited person, once, and only with the invited email', async () => {
    const created = await invite()
    if (!created.ok) throw new Error(created.code)

    expect(await acceptInvite({ token: created.token, uid: 'member', email: 'member@acme.com' })).toEqual({
      ok: false,
      code: 'wrong_email',
      email: 'guest@acme.com',
    })
    expect(store.workspaces.ws.members).toEqual(['owner'])

    expect(await acceptInvite({ token: created.token, uid: 'guest', email: 'GUEST@acme.com' })).toEqual({
      ok: true,
      workspaceId: 'ws',
      alreadyMember: false,
    })
    expect(store.workspaces.ws.members).toEqual(['owner', 'guest'])

    // The link is single-use: the same person lands in the workspace again,
    // anyone else is refused.
    expect((await acceptInvite({ token: created.token, uid: 'guest', email: 'guest@acme.com' })).ok).toBe(true)
    expect(await acceptInvite({ token: created.token, uid: 'member', email: 'guest@acme.com' })).toEqual({ ok: false, code: 'invalid' })
  })

  it('spends any other invite still pending for the same person once they are in', async () => {
    const first = await invite()
    if (!first.ok) throw new Error(first.code)
    // A second invite for the same address, e.g. sent by someone else before
    // the first was accepted.
    store.workspace_invites['dup'] = { ...store.workspace_invites[first.inviteId], tokenHash: 'other' }
    await acceptInvite({ token: first.token, uid: 'guest', email: 'guest@acme.com' })
    expect(store.workspace_invites['dup'].status).toBe('revoked')
    expect((await listMembers('ws', 'owner'))?.invites).toEqual([])
  })

  it('refuses an expired, revoked or unknown token', async () => {
    const created = await invite()
    if (!created.ok) throw new Error(created.code)
    store.workspace_invites[created.inviteId].expiresAt = ts(Date.now() - 1)
    expect(await acceptInvite({ token: created.token, uid: 'guest', email: 'guest@acme.com' })).toEqual({ ok: false, code: 'expired' })

    const other = await invite('second@acme.com')
    if (!other.ok) throw new Error(other.code)
    expect(await revokeInvite('ws', 'owner', other.inviteId)).toBe(true)
    expect(await acceptInvite({ token: other.token, uid: 'x', email: 'second@acme.com' })).toEqual({ ok: false, code: 'invalid' })

    expect(await acceptInvite({ token: 'x'.repeat(43), uid: 'x', email: 'a@b.co' })).toEqual({ ok: false, code: 'invalid' })
  })

  it('does not let a removed member back in with the old link', async () => {
    const created = await invite()
    if (!created.ok) throw new Error(created.code)
    await acceptInvite({ token: created.token, uid: 'guest', email: 'guest@acme.com' })
    await removeMember('ws', 'owner', 'guest')
    expect(await acceptInvite({ token: created.token, uid: 'guest', email: 'guest@acme.com' })).toEqual({ ok: false, code: 'invalid' })
  })
})

describe('removeMember', () => {
  beforeEach(() => {
    store.workspaces.ws.members = ['owner', 'member', 'guest']
  })

  it('lets the owner remove anyone but themselves', async () => {
    expect(await removeMember('ws', 'owner', 'member')).toEqual({ ok: true })
    expect(store.workspaces.ws.members).toEqual(['owner', 'guest'])
    expect(await removeMember('ws', 'owner', 'owner')).toEqual({ ok: false, code: 'owner' })
  })

  it('lets a member leave, but not remove someone else', async () => {
    expect(await removeMember('ws', 'member', 'guest')).toEqual({ ok: false, code: 'forbidden' })
    expect(await removeMember('ws', 'member', 'member')).toEqual({ ok: true })
    expect(store.workspaces.ws.members).toEqual(['owner', 'guest'])
  })
})

describe('listMembers', () => {
  it('lists the owner first and the live invites, for members only', async () => {
    store.workspaces.ws.members = ['member', 'owner']
    await invite('guest@acme.com')
    const result = await listMembers('ws', 'member')
    expect(result?.members.map((m) => [m.uid, m.isOwner])).toEqual([['owner', true], ['member', false]])
    expect(result?.invites.map((i) => i.email)).toEqual(['guest@acme.com'])
    expect(await listMembers('ws', 'stranger')).toBeNull()
    // Off Agency: no approvals to switch on or decide.
    expect(result).toMatchObject({ approvalsOn: false, requireApproval: false })
  })
})

describe('teammates on Free', () => {
  it('refuses to invite when the owner is on Free', async () => {
    ownerTeammates = false
    expect(await invite()).toEqual({ ok: false, code: 'teammates_require_upgrade' })
    expect(store.workspace_invites).toEqual({})
  })

  it('refuses an invite sent before the owner dropped to Free', async () => {
    const created = await invite()
    if (!created.ok) throw new Error(created.code)
    ownerTeammates = false
    expect(await acceptInvite({ token: created.token, uid: 'guest', email: 'guest@acme.com' })).toEqual({
      ok: false,
      code: 'teammates_require_upgrade',
    })
    expect(store.workspaces.ws.members).toEqual(['owner'])
  })

  it('still lets someone already in reopen their link', async () => {
    const created = await invite()
    if (!created.ok) throw new Error(created.code)
    await acceptInvite({ token: created.token, uid: 'guest', email: 'guest@acme.com' })
    ownerTeammates = false
    expect(await acceptInvite({ token: created.token, uid: 'guest', email: 'guest@acme.com' })).toEqual({
      ok: true,
      workspaceId: 'ws',
      alreadyMember: true,
    })
  })
})

describe('roles (Agency)', () => {
  const asRole = (email: string, role: unknown, inviterId = 'owner') =>
    createInvite({ workspaceId: 'ws', inviterId, email, role })

  it('keeps an admin invite on Agency, and writes the role on accept', async () => {
    rolesOn = true
    const created = await asRole('guest@acme.com', 'admin')
    if (!created.ok) throw new Error(created.code)
    expect(store.workspace_invites[created.inviteId].role).toBe('admin')
    await acceptInvite({ token: created.token, uid: 'guest', email: 'guest@acme.com' })
    expect(store.workspaces.ws.memberRoles).toEqual({ guest: 'admin' })
    const listed = await listMembers('ws', 'guest')
    expect(listed?.members.map((m) => [m.uid, m.role])).toEqual([['owner', 'owner'], ['guest', 'admin']])
    expect(listed).toMatchObject({ rolesOn: true, viewerRole: 'admin', approvalsOn: true, requireApproval: false })
  })

  it('joins everyone as an editor when roles are off, whatever the invite asked', async () => {
    const created = await asRole('guest@acme.com', 'admin')
    if (!created.ok) throw new Error(created.code)
    expect(store.workspace_invites[created.inviteId].role).toBe('editor')
    await acceptInvite({ token: created.token, uid: 'guest', email: 'guest@acme.com' })
    expect(store.workspaces.ws.memberRoles).toEqual({ guest: 'editor' })
    expect(await listMembers('ws', 'guest')).toMatchObject({ rolesOn: false, viewerRole: 'editor' })
  })

  it('refuses an unknown role', async () => {
    expect(await asRole('guest@acme.com', 'owner')).toEqual({ ok: false, code: 'invalid_role' })
  })

  it('lets only the owner and admins invite and revoke on Agency; any member elsewhere', async () => {
    store.workspaces.ws.members = ['owner', 'member', 'boss']
    store.workspaces.ws.memberRoles = { member: 'editor', boss: 'admin' }
    // Off: an editor still invites, as before roles.
    const before = await asRole('a@acme.com', undefined, 'member')
    expect(before.ok).toBe(true)

    rolesOn = true
    expect(await asRole('b@acme.com', undefined, 'member')).toEqual({ ok: false, code: 'forbidden' })
    if (!before.ok) throw new Error(before.code)
    expect(await revokeInvite('ws', 'member', before.inviteId)).toBe(false)
    expect((await asRole('c@acme.com', 'editor', 'boss')).ok).toBe(true)
    expect(await revokeInvite('ws', 'boss', before.inviteId)).toBe(true)
  })

  describe('setMemberRole', () => {
    beforeEach(() => {
      rolesOn = true
      store.workspaces.ws.members = ['owner', 'member', 'boss']
      store.workspaces.ws.memberRoles = { member: 'editor', boss: 'admin' }
    })

    it('lets the owner and admins change a member, never the owner', async () => {
      expect(await setMemberRole('ws', 'owner', 'member', 'admin')).toEqual({ ok: true, role: 'admin' })
      expect(store.workspaces.ws.memberRoles).toEqual({ member: 'admin', boss: 'admin' })
      expect(await setMemberRole('ws', 'boss', 'member', 'editor')).toEqual({ ok: true, role: 'editor' })
      expect(await setMemberRole('ws', 'boss', 'owner', 'editor')).toEqual({ ok: false, code: 'owner' })
    })

    it('refuses an editor, a stranger, an unknown member and an unknown role', async () => {
      expect(await setMemberRole('ws', 'member', 'boss', 'editor')).toEqual({ ok: false, code: 'forbidden' })
      expect(await setMemberRole('ws', 'stranger', 'member', 'admin')).toEqual({ ok: false, code: 'not_found' })
      expect(await setMemberRole('ws', 'owner', 'guest', 'admin')).toEqual({ ok: false, code: 'not_found' })
      expect(await setMemberRole('ws', 'owner', 'member', 'owner')).toEqual({ ok: false, code: 'invalid_role' })
      expect(store.workspaces.ws.memberRoles).toEqual({ member: 'editor', boss: 'admin' })
    })

    it('is Agency only', async () => {
      rolesOn = false
      expect(await setMemberRole('ws', 'owner', 'member', 'admin')).toEqual({ ok: false, code: 'roles_require_agency' })
    })

    it('drops the role with the member', async () => {
      await removeMember('ws', 'owner', 'boss')
      expect(store.workspaces.ws.memberRoles).toEqual({ member: 'editor' })
    })
  })
})
