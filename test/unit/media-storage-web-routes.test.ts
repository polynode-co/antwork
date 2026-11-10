/**
 * The web app's doors for the media storage limit (`storage-limit.ts`):
 *
 * - `POST /api/media/upload-url` refuses before signing, so the browser never
 *   writes the bytes; a logo is not library media and is not checked;
 * - `POST /api/workspace/[id]/media` (the register) checks again with the same
 *   size, for files uploaded together that each passed alone;
 * - `GET /api/workspace/[id]/media?storage=1` is the media page's usage line;
 * - `DELETE /api/workspace/[id]/media` refuses a file a post still uses, like
 *   MCP and the API, so a stale count in the page cannot break a post.
 *
 * The refusal is a 402 with the code `apiResponseError` reads and the plan link
 * the toast follows.
 */

jest.mock('@/lib/api-auth', () => ({ verifyAuthAndSubscription: jest.fn(async () => ({ userId: 'u1' })) }))
jest.mock('@/lib/workspace-access', () => ({ isWorkspaceMember: jest.fn(async () => true) }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async (e: unknown) => new Response(JSON.stringify({ error: String(e) }), { status: 500 })),
}))
const getSignedUrl = jest.fn(async () => ['https://storage.googleapis.com/signed'])
jest.mock('@/lib/firebase-admin', () => ({
  initializeAdmin: jest.fn(),
  canSignUrls: jest.fn(async () => true),
  getAdminStorage: () => ({ bucket: () => ({ name: 'bkt', file: () => ({ getSignedUrl }) }) }),
  adminDb: { collection: () => ({ doc: () => ({ get: async () => ({ exists: true, data: () => ({ isActive: true }) }) }) }) },
}))
jest.mock('@/lib/media/library', () => ({
  countMedia: jest.fn(),
  deleteMedia: jest.fn(),
  listAllMedia: jest.fn(),
  registerMedia: jest.fn(async () => 'm-new'),
}))
jest.mock('@/lib/media/storage-limit', () => ({
  ...jest.requireActual('@/lib/media/storage-limit'),
  checkMediaStorage: jest.fn(async () => ({ ok: true })),
  workspaceOwnerStorage: jest.fn(async () => ({
    ownerId: 'owner',
    usedBytes: 322_122_547,
    limitBytes: 10 * 1024 ** 3,
    limitGb: 10,
    tier: 'builder',
    trialPlan: null,
  })),
}))

import { POST as uploadUrl } from '@/app/api/media/upload-url/route'
import { DELETE as deleteRoute, GET as listMedia, POST as registerRoute } from '@/app/api/workspace/[workspaceId]/media/route'
import { deleteMedia, registerMedia } from '@/lib/media/library'
import { checkMediaStorage, type StorageRefusal } from '@/lib/media/storage-limit'

const REFUSAL: StorageRefusal = {
  code: 'storage_limit_reached',
  message: 'This file would take media storage past the 10 GB included in the Pro plan (9.9 GB used across all the owner\'s workspaces).',
  userMessage: 'Your Pro plan includes 10 GB of media storage across your workspaces.',
  upgradeUrl: 'https://antwork.io/billing?reason=storage_limit&ref=mcp_storage',
  upgradeHref: '/billing?plan=business&reason=storage_limit',
  nextPlan: 'business',
      topPlan: false,
  usedBytes: 9.9 * 1024 ** 3,
  limitBytes: 10 * 1024 ** 3,
  incomingBytes: 200 * 1024 ** 2,
}
const WEB_REFUSAL = {
  error: REFUSAL.message,
  code: 'storage_limit_reached',
  upgradeHref: '/billing?plan=business&reason=storage_limit',
  nextPlan: 'business',
  usedBytes: REFUSAL.usedBytes,
  limitBytes: REFUSAL.limitBytes,
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const req = (body: unknown, url = 'https://antwork.io/api/x'): any => ({
  json: async () => body,
  url,
  nextUrl: new URL(url),
  headers: new Headers(),
})
const params = { params: Promise.resolve({ workspaceId: 'ws-a' }) }

beforeEach(() => jest.clearAllMocks())

describe('POST /api/media/upload-url', () => {
  const VIDEO = { workspaceId: 'ws-a', fileName: 'launch.mp4', contentType: 'video/mp4', size: 200 * 1024 ** 2 }

  it('signs an upload that fits, checking the size first', async () => {
    const res = await uploadUrl(req(VIDEO))
    expect(res.status).toBe(200)
    expect(checkMediaStorage).toHaveBeenCalledWith({ workspaceId: 'ws-a', actorId: 'u1', incomingBytes: VIDEO.size })
    expect(getSignedUrl).toHaveBeenCalled()
  })

  it('refuses past the plan storage before signing, so nothing reaches the bucket', async () => {
    ;(checkMediaStorage as jest.Mock).mockResolvedValueOnce({ ok: false, refusal: REFUSAL })
    const res = await uploadUrl(req(VIDEO))
    expect(res.status).toBe(402)
    expect(await res.json()).toEqual(WEB_REFUSAL)
    expect(getSignedUrl).not.toHaveBeenCalled()
  })

  it('does not count a workspace logo', async () => {
    const res = await uploadUrl(req({ ...VIDEO, fileName: 'logo.png', contentType: 'image/png', size: 1000, kind: 'logo' }))
    expect(res.status).toBe(200)
    expect(checkMediaStorage).not.toHaveBeenCalled()
  })
})

describe('POST /api/workspace/[workspaceId]/media (register)', () => {
  const FILE = { url: 'https://firebasestorage.googleapis.com/x', name: 'a.mp4', type: 'video', size: 5000 }

  it('records a file that fits', async () => {
    const res = await registerRoute(req(FILE), params)
    expect(res.status).toBe(200)
    expect(checkMediaStorage).toHaveBeenCalledWith({ workspaceId: 'ws-a', actorId: 'u1', incomingBytes: 5000 })
    expect(registerMedia).toHaveBeenCalled()
  })

  it('refuses one past the plan storage, writing no record', async () => {
    ;(checkMediaStorage as jest.Mock).mockResolvedValueOnce({ ok: false, refusal: REFUSAL })
    const res = await registerRoute(req(FILE), params)
    expect(res.status).toBe(402)
    expect(await res.json()).toEqual(WEB_REFUSAL)
    expect(registerMedia).not.toHaveBeenCalled()
  })
})

describe('GET /api/workspace/[workspaceId]/media?storage=1', () => {
  it("answers the owner's usage and the plan's limit", async () => {
    const res = await listMedia(req(null, 'https://antwork.io/api/workspace/ws-a/media?storage=1'), params)
    expect(await res.json()).toEqual({ usedBytes: 322_122_547, limitBytes: 10 * 1024 ** 3, limitGb: 10 })
  })
})

describe('DELETE /api/workspace/[workspaceId]/media', () => {
  const del = () => deleteRoute(req(null, 'https://antwork.io/api/workspace/ws-a/media?mediaId=m1'), params)

  it('asks the library to refuse a file a post uses, and answers 409 with the posts', async () => {
    const usedInPosts = [{ id: 'p1', status: 'scheduled', scheduledFor: '2026-10-30T11:00:00.000Z' }]
    ;(deleteMedia as jest.Mock).mockResolvedValueOnce({ status: 'in_use', name: 'photo.jpg', usedInPosts })
    const res = await del()
    expect(deleteMedia).toHaveBeenCalledWith('ws-a', 'm1', { refuseInUse: true })
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'media_in_use', code: 'media_in_use', usedInPosts })
  })

  it('deletes an unused file', async () => {
    ;(deleteMedia as jest.Mock).mockResolvedValueOnce({ status: 'deleted', mediaId: 'm1' })
    const res = await del()
    expect(res.status).toBe(200)
  })
})
