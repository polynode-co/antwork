/**
 * `/api/workspace/[workspaceId]/media/fit`: the composer's "Crop to fit" /
 * "Fit with background". Authenticated and role-checked, the platform read off
 * the account (never the browser), refused where the platform has no ratio
 * rule; otherwise `fitMediaList` (mocked here) answers the swapped list and
 * nothing writes a post.
 */

type Doc = Record<string, unknown>

let accounts: Record<string, Doc>

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: jest.fn(() => ({
    collection: (name: string) => ({
      doc: (id: string) => ({
        get: async () => (name === 'social_accounts' && id in accounts
          ? { exists: true, data: () => accounts[id] }
          : { exists: false, data: () => undefined }),
        set: async () => { throw new Error('the fit route writes no document') },
        update: async () => { throw new Error('the fit route writes no document') },
      }),
    }),
  })),
}))
jest.mock('@/lib/api-auth', () => ({ verifyAuthOrRespond: jest.fn() }))
jest.mock('@/lib/workspace-access', () => ({ canInWorkspace: jest.fn() }))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async (_e: unknown, _s: string, o: { body?: unknown } = {}) =>
    new Response(JSON.stringify(o.body ?? {}), { status: 500 })
  ),
}))
jest.mock('@/lib/media/fit-image', () => ({ FIT_MODES: ['crop', 'pad'] }))
jest.mock('@/lib/posts/fit-post-media', () => ({ fitMediaList: jest.fn() }))

import { NextResponse } from 'next/server'
import { POST } from '@/app/api/workspace/[workspaceId]/media/fit/route'
import { verifyAuthOrRespond } from '@/lib/api-auth'
import { canInWorkspace } from '@/lib/workspace-access'
import { captureServer } from '@/lib/server-analytics'
import { serverErrorResponse } from '@/lib/api-error'
import { fitMediaList } from '@/lib/posts/fit-post-media'

const auth = verifyAuthOrRespond as jest.Mock
const can = canInWorkspace as jest.Mock
const fit = fitMediaList as jest.Mock

const call = (body: unknown, workspaceId = 'ws-1') =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  POST({ json: async () => body } as any, { params: Promise.resolve({ workspaceId }) })

const A = 'https://firebasestorage.googleapis.com/v0/b/x/o/workspaces%2Fws-1%2Fa.png?alt=media'
const V = 'https://firebasestorage.googleapis.com/v0/b/x/o/workspaces%2Fws-1%2Fv.mp4?alt=media'
const FITTED = 'https://firebasestorage.googleapis.com/v0/b/x/o/workspaces%2Fws-1%2Ffit.jpg?alt=media'

beforeEach(() => {
  jest.clearAllMocks()
  accounts = {
    'acc-ig': { workspaceId: 'ws-1', platform: 'Instagram' },
    'acc-li': { workspaceId: 'ws-1', platform: 'linkedin' },
    'acc-other': { workspaceId: 'ws-2', platform: 'instagram' },
  }
  auth.mockResolvedValue({ userId: 'u1' })
  can.mockImplementation(async (uid: string, wid: string, action: string) =>
    uid === 'u1' && wid === 'ws-1' && action === 'edit_post')
  fit.mockResolvedValue({
    list: [FITTED, V],
    fitted: [{ from: A, url: FITTED, mediaId: 'm1', width: 1080, height: 1350 }],
    fitNotes: [],
  })
})

describe('POST /api/workspace/[workspaceId]/media/fit', () => {
  it('answers 401 without a valid token', async () => {
    auth.mockResolvedValueOnce(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await call({ accountId: 'acc-ig', mediaUrls: [A], mode: 'crop' })).status).toBe(401)
    expect(fit).not.toHaveBeenCalled()
  })

  it('refuses a caller who may not edit posts in the workspace', async () => {
    const res = await call({ accountId: 'acc-ig', mediaUrls: [A], mode: 'crop' }, 'ws-2')
    expect(res.status).toBe(403)
    expect(can).toHaveBeenCalledWith('u1', 'ws-2', 'edit_post')
    expect(fit).not.toHaveBeenCalled()
  })

  it.each([
    [{ mediaUrls: [A], mode: 'crop' }],
    [{ accountId: 'acc-ig', mediaUrls: [], mode: 'crop' }],
    [{ accountId: 'acc-ig', mediaUrls: [A, 3], mode: 'crop' }],
    [{ accountId: 'acc-ig', mediaUrls: Array.from({ length: 21 }, (_, i) => `${A}&i=${i}`), mode: 'crop' }],
    [{ accountId: 'acc-ig', mediaUrls: [A], mode: 'stretch' }],
    [null],
  ])('refuses a malformed body %j', async (body) => {
    const res = await call(body)
    expect(res.status).toBe(400)
    expect((await res.json()).code).toBe('invalid_arguments')
    expect(fit).not.toHaveBeenCalled()
  })

  it("answers 404 for an account outside the workspace, or none", async () => {
    expect((await call({ accountId: 'acc-other', mediaUrls: [A], mode: 'crop' })).status).toBe(404)
    expect((await call({ accountId: 'nope', mediaUrls: [A], mode: 'crop' })).status).toBe(404)
    expect(fit).not.toHaveBeenCalled()
  })

  it('refuses a platform with no ratio rule, and an Instagram story', async () => {
    const li = await call({ accountId: 'acc-li', mediaUrls: [A], mode: 'crop' })
    expect(li.status).toBe(400)
    expect((await li.json()).code).toBe('no_ratio_rule')
    const story = await call({
      accountId: 'acc-ig',
      mediaUrls: [A],
      mode: 'pad',
      platformMetadata: { 'acc-ig': { publishType: 'story' } },
    })
    expect(story.status).toBe(400)
    expect((await story.json()).code).toBe('no_ratio_rule')
    expect(fit).not.toHaveBeenCalled()
  })

  it("fits against the account's platform and answers the swapped list", async () => {
    const res = await call({ accountId: 'acc-ig', mediaUrls: [A, V], mode: 'pad' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      mediaUrls: [FITTED, V],
      fitted: [{ from: A, url: FITTED, mediaId: 'm1', width: 1080, height: 1350 }],
      fitNotes: [],
    })
    expect(fit).toHaveBeenCalledWith(
      { workspaceId: 'ws-1', actorId: 'u1', mode: 'pad' },
      [A, V],
      expect.objectContaining({ label: '4:5 to 1.91:1' }),
    )
    expect(captureServer).toHaveBeenCalledWith('u1', 'media_fit_applied', {
      workspace_id: 'ws-1',
      platform: 'instagram',
      mode: 'pad',
      fitted_count: 1,
      note_reasons: [],
    })
  })

  it('passes the engine notes through when nothing could be fitted', async () => {
    fit.mockResolvedValueOnce({ list: [A], fitted: [], fitNotes: [{ url: A, reason: 'unreadable', message: 'x' }] })
    const res = await call({ accountId: 'acc-ig', mediaUrls: [A], mode: 'crop' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ mediaUrls: [A], fitted: [], fitNotes: [{ url: A, reason: 'unreadable', message: 'x' }] })
    expect(captureServer).toHaveBeenCalledWith('u1', 'media_fit_applied', expect.objectContaining({ fitted_count: 0, note_reasons: ['unreadable'] }))
  })

  it('reports an engine failure as a 500', async () => {
    fit.mockRejectedValueOnce(new Error('boom'))
    const res = await call({ accountId: 'acc-ig', mediaUrls: [A], mode: 'crop' })
    expect(res.status).toBe(500)
    expect(serverErrorResponse).toHaveBeenCalledWith(expect.any(Error), 'api.workspace.media_fit', expect.objectContaining({ distinctId: 'u1' }))
  })
})
