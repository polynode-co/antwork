/**
 * Owner, admin and editor (`lib/workspace-roles.ts`, `lib/workspace-access.ts`):
 * the `can` matrix with roles on (Agency) and off, reading a member's role,
 * and the boundaries that use them: the agent's internal routes, the role
 * change endpoint, and the media download that checked the wrong path.
 */
import { NextRequest } from 'next/server'

type Doc = Record<string, unknown>
const store: Record<string, Record<string, Doc>> = {}

jest.mock('@/lib/firebase-admin', () => {
  const db = {
    collection: (name: string) => ({
      doc: (id: string) => ({
        get: async () => ({ exists: !!store[name]?.[id], data: () => store[name]?.[id] }),
      }),
    }),
  }
  return { getAdminDb: () => db, adminDb: db, getAdminStorage: () => ({ bucket: () => ({ file: () => storageFile }) }) }
})
const storageFile = {
  exists: jest.fn(async () => [true]),
  getMetadata: jest.fn(async () => [{ contentType: 'image/png' }]),
  download: jest.fn(async () => [Buffer.from('png')]),
}

let rolesOn = false
const hasFeature = jest.fn(async (_owner: string, feature: string) => feature === 'roles' && rolesOn)
jest.mock('@/lib/billing/agency-features', () => ({ hasFeature: (o: string, f: string) => hasFeature(o, f) }))
jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: jest.fn(async () => true) }))
const unschedulePostById = jest.fn(async () => undefined)
jest.mock('@/lib/posts/unschedule-post', () => ({ unschedulePostById: (...a: unknown[]) => unschedulePostById(...(a as [])) }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async (e: unknown) => new Response(JSON.stringify({ error: String(e) }), { status: 500 })),
}))
let authedAs = 'owner'
jest.mock('@/lib/api-auth', () => ({ verifyAuthOrRespond: jest.fn(async () => ({ userId: authedAs })) }))
const setMemberRole = jest.fn()
jest.mock('@/lib/workspaces/invites', () => ({
  removeMember: jest.fn(),
  setMemberRole: (...a: unknown[]) => setMemberRole(...a),
}))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))

import { can, roleIn, type WorkspaceAction, type WorkspaceRole } from '@/lib/workspace-roles'
import { canInWorkspace, isWorkspaceMember, workspaceAccess, workspaceRole } from '@/lib/workspace-access'
import { internalActorRefusal } from '@/lib/mcp/internal-actor'
import { POST as unscheduleRoute } from '@/app/api/internal/workspace/[workspaceId]/unschedule-post/route'
import { PATCH as setRoleRoute } from '@/app/api/workspace/[workspaceId]/members/[memberId]/route'
import { GET as downloadRoute } from '@/app/api/workspace/[workspaceId]/media/download/route'

const ACTIONS: WorkspaceAction[] = [
  'invite',
  'set_role',
  'edit_settings',
  'manage_client_links',
  'disconnect_account',
  'manage_approvals',
  'approve_post',
  'edit_post',
  'send_post',
]

beforeEach(() => {
  rolesOn = false
  authedAs = 'owner'
  hasFeature.mockClear()
  unschedulePostById.mockClear()
  storageFile.download.mockClear()
  setMemberRole.mockReset()
  for (const k of Object.keys(store)) delete store[k]
  store.workspaces = {
    ws: {
      ownerId: 'owner',
      members: ['owner', 'boss', 'writer', 'legacy'],
      memberRoles: { boss: 'admin', writer: 'editor' },
      isActive: true,
    },
    gone: { ownerId: 'owner', members: ['owner'], isActive: false, deletedAt: { seconds: 1 } },
  }
  store.posts = { p1: { workspaceId: 'ws', status: 'scheduled' } }
})

describe('can', () => {
  it('gives the owner and admins everything, and editors only posts, when roles are on', () => {
    for (const action of ACTIONS) {
      expect(can('owner', action, true)).toBe(true)
      expect(can('admin', action, true)).toBe(true)
      expect(can('editor', action, true)).toBe(action === 'edit_post' || action === 'send_post')
    }
  })

  it('keeps every member at today\'s powers when roles are off: all but disconnect', () => {
    for (const role of ['admin', 'editor'] as WorkspaceRole[]) {
      for (const action of ACTIONS) expect(can(role, action, false)).toBe(action !== 'disconnect_account')
    }
    for (const action of ACTIONS) expect(can('owner', action, false)).toBe(true)
  })

  it('refuses a non-member everything', () => {
    for (const action of ACTIONS) {
      expect(can(null, action, true)).toBe(false)
      expect(can(null, action, false)).toBe(false)
    }
  })
})

describe('roleIn and workspaceRole', () => {
  it('reads owner, admin, editor, a missing entry as editor, and null outside', async () => {
    expect(await workspaceRole('owner', 'ws')).toBe('owner')
    expect(await workspaceRole('boss', 'ws')).toBe('admin')
    expect(await workspaceRole('writer', 'ws')).toBe('editor')
    expect(await workspaceRole('legacy', 'ws')).toBe('editor')
    expect(await workspaceRole('stranger', 'ws')).toBeNull()
    expect(await workspaceRole('owner', 'missing')).toBeNull()
    expect(await workspaceRole(undefined, 'ws')).toBeNull()
  })

  it('treats a deleted workspace as belonging to nobody', async () => {
    expect(await workspaceRole('owner', 'gone')).toBeNull()
    expect(await isWorkspaceMember('owner', 'gone')).toBe(false)
    expect(roleIn({ ownerId: 'o', members: ['o'], deletedAt: 1 }, 'o')).toBeNull()
  })

  it('does not take an admin entry for someone no longer in `members`', () => {
    expect(roleIn({ ownerId: 'o', members: ['o'], memberRoles: { ex: 'admin' } }, 'ex')).toBeNull()
  })
})

describe('canInWorkspace and workspaceAccess', () => {
  it('reads the plan only when the role alone does not settle it', async () => {
    expect(await canInWorkspace('writer', 'ws', 'send_post')).toBe(true)
    expect(hasFeature).not.toHaveBeenCalled()
    expect(await canInWorkspace('writer', 'ws', 'edit_settings')).toBe(true)
    rolesOn = true
    expect(await canInWorkspace('writer', 'ws', 'edit_settings')).toBe(false)
    expect(await canInWorkspace('boss', 'ws', 'edit_settings')).toBe(true)
    expect(await canInWorkspace('stranger', 'ws', 'send_post')).toBe(false)
  })

  it('answers role, owner and rolesOn in one call, null for a non-member', async () => {
    rolesOn = true
    expect(await workspaceAccess('boss', 'ws')).toEqual({ role: 'admin', ownerId: 'owner', rolesOn: true })
    expect(await workspaceAccess('stranger', 'ws')).toBeNull()
  })
})

describe('the agent\'s internal routes', () => {
  const unschedule = (body: Doc) =>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    unscheduleRoute({ json: async () => body } as any, { params: Promise.resolve({ workspaceId: 'ws' }) })

  it('refuses an actor outside the workspace with not_a_member, before touching the post', async () => {
    const res = await unschedule({ postId: 'p1', actorId: 'stranger' })
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ error: 'not_a_member' })
    expect(unschedulePostById).not.toHaveBeenCalled()
  })

  it('refuses a call with no actor', async () => {
    const res = await unschedule({ postId: 'p1' })
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: 'invalid_arguments' })
  })

  it('lets an editor send on Agency', async () => {
    rolesOn = true
    expect((await unschedule({ postId: 'p1', actorId: 'writer' })).status).toBe(200)
    expect(unschedulePostById).toHaveBeenCalled()
  })

  it('answers role_forbidden for a member whose role does not allow the action', async () => {
    rolesOn = true
    const res = await internalActorRefusal('writer', 'ws', 'edit_settings')
    expect(res?.status).toBe(403)
    expect(await res?.json()).toMatchObject({ error: 'role_forbidden' })
    expect(await internalActorRefusal('boss', 'ws', 'edit_settings')).toBeNull()
  })
})

describe('PATCH /api/workspace/[workspaceId]/members/[memberId]', () => {
  const patch = (body: unknown) =>
    setRoleRoute(
      new NextRequest('http://localhost/api/workspace/ws/members/writer', { method: 'PATCH', body: JSON.stringify(body) }),
      { params: Promise.resolve({ workspaceId: 'ws', memberId: 'writer' }) },
    )

  it('passes the caller, the member and the role through, and answers the new role', async () => {
    setMemberRole.mockResolvedValue({ ok: true, role: 'admin' })
    const res = await patch({ role: 'admin' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, role: 'admin' })
    expect(setMemberRole).toHaveBeenCalledWith('ws', 'owner', 'writer', 'admin')
  })

  it.each([
    ['forbidden', 403],
    ['not_found', 404],
    ['owner', 409],
    ['invalid_role', 400],
    ['roles_require_agency', 402],
  ])('answers %s with %i', async (code, status) => {
    setMemberRole.mockResolvedValue({ ok: false, code })
    const res = await patch({ role: 'editor' })
    expect(res.status).toBe(status)
    expect(await res.json()).toMatchObject({ code })
  })
})

describe('GET /api/workspace/[workspaceId]/media/download', () => {
  const download = (mediaId: string) =>
    downloadRoute(
      new NextRequest(`http://localhost/api/workspace/ws/media/download?mediaId=${encodeURIComponent(mediaId)}`),
      { params: Promise.resolve({ workspaceId: 'ws' }) },
    )
  const storage = (path: string) =>
    `https://firebasestorage.googleapis.com/v0/b/bucket/o/${encodeURIComponent(path)}?alt=media`

  it('serves a file under this workspace to a member', async () => {
    authedAs = 'writer'
    expect((await download(storage('workspaces/ws/media/a.png'))).status).toBe(200)
  })

  it('refuses a non-member', async () => {
    authedAs = 'stranger'
    expect((await download(storage('workspaces/ws/media/a.png'))).status).toBe(403)
  })

  it('refuses a proxy URL that names this workspace outside and another inside', async () => {
    const outer = `https://antwork.io/o/${encodeURIComponent('workspaces/ws/x')}/api/image/proxy?url=${encodeURIComponent(
      storage('workspaces/other/media/secret.png'),
    )}`
    expect((await download(outer)).status).toBe(403)
    expect(storageFile.download).not.toHaveBeenCalled()
  })
})
