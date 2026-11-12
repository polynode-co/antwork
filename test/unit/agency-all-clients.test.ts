/**
 * The all-clients view (Agency): who gets in (`agencyAccess`), what the tiles
 * count (`buildOverview`), and that every cross-workspace read goes 30
 * workspaces per query (`workspaceId in [...]`, Firestore's cap), so 31
 * clients cost two queries, not 31.
 */
import { NextRequest } from 'next/server'

type Filter = [string, string, unknown]
interface Recorded {
  collection: string
  filters: Filter[]
  orderBy: Array<[string, string]>
  limit?: number
  count?: boolean
}

const queries: Recorded[] = []
let docsFor: (q: Recorded) => Array<{ id: string; data: Record<string, unknown> }> = () => []

function query(collection: string, state: Omit<Recorded, 'collection'> = { filters: [], orderBy: [] }) {
  const next = (patch: Partial<Recorded>) => query(collection, { ...state, ...patch })
  return {
    where: (field: string, op: string, value: unknown) => next({ filters: [...state.filters, [field, op, value]] }),
    orderBy: (field: string, dir = 'asc') => next({ orderBy: [...state.orderBy, [field, dir]] }),
    limit: (n: number) => next({ limit: n }),
    count: () => ({
      get: async () => {
        const q = { collection, ...state, count: true }
        queries.push(q)
        return { data: () => ({ count: docsFor(q).length }) }
      },
    }),
    get: async () => {
      const q = { collection, ...state }
      queries.push(q)
      const docs = docsFor(q).map((d) => ({ id: d.id, data: () => d.data }))
      return { docs, empty: docs.length === 0 }
    },
  }
}

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({ collection: (name: string) => query(name) }),
}))

jest.mock('@/lib/api-auth', () => ({
  verifyAuthOrRespond: async () => ({ userId: 'me' }),
}))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: async () => new Response('{}', { status: 500 }),
}))

const hasFeature = jest.fn()
jest.mock('@/lib/billing/agency-features', () => ({ hasFeature: (...a: unknown[]) => hasFeature(...a) }))

import {
  agencyAccess,
  agencyOverview,
  agencyPosts,
  buildOverview,
  chunk,
  type AgencyWorkspace,
} from '@/lib/agency/all-clients'

const ws = (id: string, extra: Partial<AgencyWorkspace> = {}): AgencyWorkspace => ({
  id,
  name: id,
  logoUrl: null,
  ownerId: 'me',
  role: 'owner',
  ...extra,
})

beforeEach(() => {
  queries.length = 0
  docsFor = () => []
  hasFeature.mockReset()
})

describe('buildOverview', () => {
  it('counts accounts, the ones to reconnect, held posts and the next post per client', () => {
    const overview = buildOverview({
      workspaces: [ws('pizza'), ws('dental')],
      accounts: [
        { id: 'a1', workspaceId: 'pizza', platform: 'instagram', name: 'Pizza', handle: '@pizza' },
        { id: 'a2', workspaceId: 'pizza', platform: 'x', name: 'Pizza', handle: '@pz', tokenHealthStatus: 'expiring_soon' },
        { id: 'a3', workspaceId: 'dental', platform: 'linkedin', name: 'Dental', handle: '', tokenHealthStatus: 'needs_reconnection' },
        { id: 'a4', workspaceId: 'dental', platform: 'instagram', name: 'Dental', handle: '@d', tokenHealthStatus: 'expired' },
        { id: 'a5', workspaceId: 'dental', platform: 'x', name: 'Dental', handle: '@dx', tokenHealthStatus: 'healthy' },
      ],
      pendingWorkspaceIds: ['pizza', 'pizza', 'pizza', 'dental'],
      nextAt: { pizza: '2026-10-29T12:00:00.000Z', dental: null },
      links: [
        { workspaceId: 'pizza', clientName: 'Old', createdAtMs: 1, live: true },
        { workspaceId: 'pizza', clientName: 'Maria', createdAtMs: 2, live: true },
        { workspaceId: 'pizza', clientName: 'Revoked', createdAtMs: 3, live: false },
      ],
      counts: { scheduled: 18, failed: 1 },
    })

    expect(overview.clients).toEqual([
      expect.objectContaining({ id: 'pizza', accounts: 2, platforms: ['instagram', 'x'], toReconnect: 0, toApprove: 3, nextAt: '2026-10-29T12:00:00.000Z', clientName: 'Maria' }),
      // Expiring soon still publishes; expired and needs_reconnection do not.
      expect.objectContaining({ id: 'dental', accounts: 3, platforms: ['linkedin', 'instagram', 'x'], toReconnect: 2, toApprove: 1, nextAt: null, clientName: null }),
    ])
    expect(overview.totals).toEqual({ clients: 2, accounts: 5 })
    expect(overview.counts).toEqual({ pending_approval: 4, scheduled: 18, failed: 1 })
    expect(overview.accounts.a1).toEqual({ platform: 'instagram', name: 'Pizza', handle: '@pizza' })
  })
})

describe('chunked reads', () => {
  const many = Array.from({ length: 31 }, (_, i) => `ws${String(i).padStart(2, '0')}`)

  it('splits at 30', () => {
    expect(chunk(many).map((c) => c.length)).toEqual([30, 1])
  })

  it('reads one tab for 31 workspaces in two queries, merged in order and capped', async () => {
    docsFor = (q) => {
      const ids = q.filters.find(([f]) => f === 'workspaceId')?.[2] as string[]
      return ids.slice(0, 2).map((id, i) => ({
        id: `${id}-p`,
        data: { workspaceId: id, status: 'scheduled', scheduledFor: new Date(Date.UTC(2026, 10, ids.length === 1 ? 1 : 2, i)), content: { text: 'hi' } },
      }))
    }
    const rows = await agencyPosts(many, 'scheduled')
    const posts = queries.filter((q) => q.collection === 'posts')
    expect(posts).toHaveLength(2)
    expect(posts.map((q) => (q.filters[0][2] as string[]).length)).toEqual([30, 1])
    expect(posts[0].filters).toEqual([
      ['workspaceId', 'in', many.slice(0, 30)],
      ['status', '==', 'scheduled'],
    ])
    expect(posts[0].orderBy).toEqual([['scheduledFor', 'asc']])
    expect(posts[0].limit).toBe(50)
    // The second chunk's post is the earliest, so it leads the merge.
    expect(rows.map((r) => r.id)).toEqual(['ws30-p', 'ws00-p', 'ws01-p'])
  })

  it('builds the overview in batched queries, plus one limit(1) read per client for its next post', async () => {
    const overview = await agencyOverview(many.map((id) => ws(id)))
    const batched = queries.filter((q) => q.filters.some(([f, op]) => f === 'workspaceId' && op === 'in'))
    // accounts, held posts, two counts and client links: five per chunk, two chunks.
    expect(batched).toHaveLength(10)
    const next = queries.filter((q) => q.filters.some(([f, op]) => f === 'workspaceId' && op === '=='))
    expect(next).toHaveLength(31)
    expect(next.every((q) => q.limit === 1)).toBe(true)
    expect(overview.clients).toHaveLength(31)
  })
})

describe('agencyAccess', () => {
  const workspaceDocs = (docs: Array<{ id: string; data: Record<string, unknown> }>) => {
    docsFor = (q) => (q.collection === 'workspaces' ? docs : [])
  }

  it('lets an owner on Agency in, and an admin of an Agency owner', async () => {
    workspaceDocs([
      { id: 'mine', data: { name: 'Mine', ownerId: 'me', members: ['me'] } },
      { id: 'theirs', data: { name: 'Theirs', ownerId: 'boss', members: ['boss', 'me'], memberRoles: { me: 'admin' } } },
    ])
    hasFeature.mockResolvedValue(true)
    const access = await agencyAccess('me')
    expect(access).toEqual({ ok: true, workspaces: [expect.objectContaining({ id: 'mine', role: 'owner' }), expect.objectContaining({ id: 'theirs', role: 'admin' })] })
    expect(hasFeature).toHaveBeenCalledWith('me', 'allClients')
    expect(hasFeature).toHaveBeenCalledWith('boss', 'allClients')
  })

  it('leaves out workspaces the viewer only edits', async () => {
    workspaceDocs([
      { id: 'mine', data: { name: 'Mine', ownerId: 'me', members: ['me'] } },
      { id: 'edited', data: { name: 'Edited', ownerId: 'boss', members: ['boss', 'me'] } },
    ])
    hasFeature.mockResolvedValue(true)
    const access = await agencyAccess('me')
    expect(access.ok && access.workspaces.map((w) => w.id)).toEqual(['mine'])
  })

  it('sends an owner without Agency to upgrade', async () => {
    workspaceDocs([{ id: 'mine', data: { name: 'Mine', ownerId: 'me', members: ['me'] } }])
    hasFeature.mockResolvedValue(false)
    expect(await agencyAccess('me')).toEqual({ ok: false, reason: 'upgrade' })
  })

  it('answers an editor with not found, even on an Agency workspace', async () => {
    workspaceDocs([{ id: 'edited', data: { name: 'Edited', ownerId: 'boss', members: ['boss', 'me'] } }])
    hasFeature.mockResolvedValue(true)
    expect(await agencyAccess('me')).toEqual({ ok: false, reason: 'not_found' })
    expect(hasFeature).not.toHaveBeenCalled()
  })
})

describe('the routes', () => {
  const get = async (path: string) => {
    const { GET } = path.startsWith('/api/agency/posts')
      ? await import('@/app/api/agency/posts/route')
      : await import('@/app/api/agency/overview/route')
    return GET(new NextRequest(`https://app.test${path}`))
  }

  it('answers an owner without Agency with 403 all_clients_require_agency', async () => {
    docsFor = (q) => (q.collection === 'workspaces' ? [{ id: 'mine', data: { name: 'Mine', ownerId: 'me', members: ['me'] } }] : [])
    hasFeature.mockResolvedValue(false)
    const res = await get('/api/agency/overview')
    expect(res.status).toBe(403)
    expect((await res.json()).code).toBe('all_clients_require_agency')
  })

  it('answers an editor with 404', async () => {
    docsFor = (q) => (q.collection === 'workspaces' ? [{ id: 'x', data: { name: 'X', ownerId: 'boss', members: ['boss', 'me'] } }] : [])
    hasFeature.mockResolvedValue(true)
    expect((await get('/api/agency/overview')).status).toBe(404)
    expect((await get('/api/agency/posts?status=scheduled')).status).toBe(404)
  })

  it('refuses a workspace outside the view, and an unknown tab', async () => {
    docsFor = (q) => (q.collection === 'workspaces' ? [{ id: 'mine', data: { name: 'Mine', ownerId: 'me', members: ['me'] } }] : [])
    hasFeature.mockResolvedValue(true)
    expect((await get('/api/agency/posts?status=scheduled&workspaceId=elsewhere')).status).toBe(404)
    expect((await get('/api/agency/posts?status=draft')).status).toBe(400)
    const ok = await get('/api/agency/posts?status=pending_approval&workspaceId=mine')
    expect(ok.status).toBe(200)
  })
})
