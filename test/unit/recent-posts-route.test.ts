import { NextRequest } from 'next/server'

const workspace = { ownerId: 'uid-123', members: [] as string[] }
const accounts = [
  { id: 'ok', platform: 'linkedin', accountName: 'Me', isActive: true, accessToken: 't' },
  { id: 'broken', platform: 'instagram', accountName: 'Brand', isActive: true, accessToken: 't' },
  { id: 'gone', platform: 'x', accountName: 'Old', isActive: false, accessToken: 't' },
]
function collection(name: string) {
  return {
    doc: () => ({ get: async () => ({ exists: name === 'workspaces', data: () => workspace }) }),
    where: () => ({ get: async () => ({ docs: accounts.map(a => ({ id: a.id, data: () => a })) }) }),
  }
}
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: jest.fn(() => ({ collection })) }))
jest.mock('@/lib/api-auth', () => ({ verifyAuthOrRespond: jest.fn(async () => ({ userId: 'uid-123' })) }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async () => new Response('{}', { status: 500 })),
}))
const loadRecentPosts = jest.fn()
jest.mock('@/lib/platforms/recent-posts-store', () => ({ loadRecentPosts: (...a: unknown[]) => loadRecentPosts(...a) }))

import { GET } from '@/app/api/workspace/[workspaceId]/recent-posts/route'

const call = () =>
  GET(new NextRequest('http://localhost/api/workspace/ws1/recent-posts'), {
    params: Promise.resolve({ workspaceId: 'ws1' }),
  })

beforeEach(() => {
  loadRecentPosts.mockReset()
  workspace.ownerId = 'uid-123'
})

it('ranks across accounts and drops one whose fetch fails', async () => {
  loadRecentPosts.mockImplementation(async (account: { id: string }) => {
    if (account.id === 'broken') throw new Error('token expired')
    return [
      { platformPostId: 'a', text: 'a', publishedAt: '2026-10-01T00:00:00Z', likes: 1 },
      { platformPostId: 'b', text: 'b', publishedAt: '2026-10-02T00:00:00Z', likes: 9 },
    ]
  })
  const res = await call()
  expect(res.status).toBe(200)
  const body = await res.json()
  expect(body.importedCount).toBe(2)
  expect(body.posts.map((p: { platformPostId: string }) => p.platformPostId)).toEqual(['b', 'a'])
  expect(body.posts[0]).toMatchObject({ accountId: 'ok', platform: 'linkedin', accountName: 'Me' })
  expect(loadRecentPosts).toHaveBeenCalledTimes(2) // the inactive account is never fetched
})

it('refuses a user outside the workspace', async () => {
  workspace.ownerId = 'someone-else'
  expect((await call()).status).toBe(403)
  expect(loadRecentPosts).not.toHaveBeenCalled()
})
