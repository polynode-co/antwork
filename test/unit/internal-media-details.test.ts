/** The internal `media-details` route: MCP `add_media` fills in what a library video is missing, and replaces nothing. */
import type { MemoryFirestore } from '../utils/memory-firestore'

jest.mock('@/lib/firebase-admin', () => {
  const { MemoryFirestore: Store } = jest.requireActual('../utils/memory-firestore')
  const store = new Store()
  return { getAdminDb: () => store, adminDb: store }
})
jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: jest.fn(async () => true) }))
jest.mock('@/lib/workspace-access', () => ({ isWorkspaceMember: jest.fn(async (uid: string) => uid === 'u1') }))

import { POST } from '@/app/api/internal/workspace/[workspaceId]/media-details/route'
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth'

const db = (jest.requireMock('@/lib/firebase-admin') as { getAdminDb: () => MemoryFirestore }).getAdminDb()
const details = { title: 'Hot honey', description: 'From jar to slice', suggestedAt: '2027-01-14T16:00:00.000Z' }
const call = async (body: Record<string, unknown>) => {
  const res = await POST({ json: async () => ({ actorId: 'u1', mediaId: 'v', details, ...body }) } as never, { params: Promise.resolve({ workspaceId: 'ws' }) })
  return { status: res.status, body: await res.json() }
}

beforeEach(() => {
  db.data.clear()
  db.seed('media', 'v', { workspaceId: 'ws', type: 'video', url: 'https://x/v.mp4' })
})

it('fills in an empty video, and the same call again changes nothing', async () => {
  expect(await call({})).toEqual({ status: 200, body: { details } })
  expect(db.read('media', 'v')).toMatchObject({ ...details, suggestedAt: new Date(details.suggestedAt) })
  expect(await call({})).toEqual({ status: 200, body: { details: {} } })
})

it('never replaces what someone wrote, and says so', async () => {
  db.seed('media', 'v', { workspaceId: 'ws', type: 'video', title: 'Mine' })
  expect((await call({})).body).toEqual({ details: { description: details.description, suggestedAt: details.suggestedAt }, detailsKept: ['title'] })
  expect(db.read('media', 'v')).toMatchObject({ title: 'Mine', description: details.description })
})

it('refuses an image, another workspace\'s video, an outsider, a bad time and a caller that is not the agent', async () => {
  db.seed('media', 'i', { workspaceId: 'ws', type: 'image' })
  db.seed('media', 'o', { workspaceId: 'other', type: 'video' })
  expect(await call({ mediaId: 'i' })).toEqual({ status: 400, body: { error: 'not_a_video' } })
  expect(await call({ mediaId: 'o' })).toEqual({ status: 404, body: { error: 'media_not_found' } })
  expect((await call({ actorId: 'u9' })).status).toBe(403)
  expect((await call({ details: { suggestedAt: '2027-01-14' } })).status).toBe(400)
  ;(verifyGoogleOidcRequest as jest.Mock).mockResolvedValueOnce(false)
  expect((await call({})).status).toBe(401)
  expect(db.read('media', 'o')).not.toHaveProperty('title')
})
