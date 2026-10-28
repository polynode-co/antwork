import { NextRequest, NextResponse } from 'next/server'

const workspace: { ownerId: string; members: string[] } = { ownerId: 'uid-123', members: [] }
let workspaceExists = true
const accounts = [
  { id: 'x1', platform: 'x', isActive: true },
  { id: 'li1', platform: 'linkedin' },
  { id: 'gone', platform: 'threads', isActive: false },
]
function collection(name: string) {
  return {
    doc: () => ({ get: async () => ({ data: () => (name === 'workspaces' && workspaceExists ? workspace : undefined) }) }),
    where: () => ({ get: async () => ({ docs: accounts.map((a) => ({ id: a.id, data: () => a })) }) }),
  }
}
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: jest.fn(() => ({ collection })) }))
const verifyAuthOrRespond = jest.fn()
jest.mock('@/lib/api-auth', () => ({ verifyAuthOrRespond: (...a: unknown[]) => verifyAuthOrRespond(...a) }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async () => new Response('{}', { status: 500 })),
}))
const getPostQuotaSnapshot = jest.fn()
jest.mock('@/lib/quota-helpers', () => ({ getPostQuotaSnapshot: (...a: unknown[]) => getPostQuotaSnapshot(...a) }))
const dailyCapOutlook = jest.fn()
jest.mock('@/lib/posts/daily-cap', () => ({ dailyCapOutlook: (...a: unknown[]) => dailyCapOutlook(...a) }))

import { GET } from '@/app/api/workspace/[workspaceId]/limits/route'

const call = () =>
  GET(new NextRequest('http://localhost/api/workspace/ws1/limits'), { params: Promise.resolve({ workspaceId: 'ws1' }) })

const cycle = { start: new Date('2026-10-01T00:00:00Z'), end: new Date('2026-11-01T00:00:00Z') }

beforeEach(() => {
  workspace.ownerId = 'uid-123'
  workspace.members = []
  workspaceExists = true
  verifyAuthOrRespond.mockReset().mockResolvedValue({ userId: 'uid-123' })
  getPostQuotaSnapshot.mockReset().mockResolvedValue({ plan: 'usage', used: 0, limit: null, remaining: null, cycle })
  dailyCapOutlook.mockReset().mockImplementation(async (a: { platform: string }) =>
    a.platform === 'x' ? { limit: 15, windowHours: 24, tier: 'free', publishedLast24h: 2, remaining: 13, scheduledNext24h: 1, leftNext24h: 12 } : null,
  )
})

it('answers the owner quota and each active account cap from the shared functions', async () => {
  const res = await call()
  expect(res.status).toBe(200)
  const body = await res.json()
  expect(body.posts).toEqual({
    plan: 'usage',
    used: 0,
    limit: null,
    remaining: null,
    cycleStart: '2026-10-01T00:00:00.000Z',
    cycleEnd: '2026-11-01T00:00:00.000Z',
  })
  expect(Object.keys(body.accounts).sort()).toEqual(['li1', 'x1'])
  expect(body.accounts.x1.leftNext24h).toBe(12)
  expect(body.accounts.li1).toBeNull()
  expect(getPostQuotaSnapshot).toHaveBeenCalledWith('uid-123')
  expect(dailyCapOutlook).toHaveBeenCalledWith({ id: 'x1', platform: 'x', workspaceId: 'ws1' }, 'uid-123', expect.any(Number))
})

it('flags an unreadable quota count instead of reporting zero', async () => {
  getPostQuotaSnapshot.mockResolvedValue({ plan: 'free', used: 0, limit: 30, remaining: 30, cycle, indexUnavailable: true })
  const body = await (await call()).json()
  expect(body.posts).toMatchObject({ limit: 30, usageUnavailable: true })
})

it('lets a workspace member read, keyed on the workspace owner who pays for their posts', async () => {
  workspace.ownerId = 'someone-else'
  workspace.members = ['uid-123']
  expect((await call()).status).toBe(200)
  expect(getPostQuotaSnapshot).toHaveBeenCalledWith('someone-else')
  expect(dailyCapOutlook).toHaveBeenCalledWith(expect.anything(), 'someone-else', expect.any(Number))
})

it('refuses a user outside the workspace', async () => {
  workspace.ownerId = 'someone-else'
  expect((await call()).status).toBe(403)
  expect(getPostQuotaSnapshot).not.toHaveBeenCalled()
  expect(dailyCapOutlook).not.toHaveBeenCalled()
})

it('answers 404 for a workspace that does not exist', async () => {
  workspaceExists = false
  expect((await call()).status).toBe(404)
})

it('passes an unauthenticated request through as the auth response', async () => {
  verifyAuthOrRespond.mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
  expect((await call()).status).toBe(401)
  expect(getPostQuotaSnapshot).not.toHaveBeenCalled()
})
