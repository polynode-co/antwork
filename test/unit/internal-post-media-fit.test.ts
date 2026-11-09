/** The internal `post-media-fit` route behind `add_media(fit=…)`: checks, then `fitPostMedia`. */

jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: jest.fn(async () => true) }))
jest.mock('@/lib/workspace-access', () => ({ isWorkspaceMember: jest.fn(async () => true) }))
jest.mock('@/lib/api-error', () => ({ serverErrorResponse: jest.fn() }))
jest.mock('@/lib/posts/fit-post-media', () => ({
  fitPostMedia: jest.fn(async () => ({ ok: true, attached: ['p1'], notAttached: [], publishBlockers: {}, fitted: [{ postId: 'p1' }], fitNotes: [] })),
}))

import { NextRequest } from 'next/server'
import { POST } from '@/app/api/internal/workspace/[workspaceId]/post-media-fit/route'
import { fitPostMedia } from '@/lib/posts/fit-post-media'
import { isWorkspaceMember } from '@/lib/workspace-access'

const call = (body: unknown) =>
  POST(new NextRequest('http://x/api/internal/workspace/ws1/post-media-fit', { method: 'POST', body: JSON.stringify(body) }), {
    params: Promise.resolve({ workspaceId: 'ws1' }),
  })

describe('POST post-media-fit', () => {
  it('fits for a member and answers the attach shape plus fitted', async () => {
    const res = await call({ postIds: ['p1'], mode: 'pad', mediaUrls: ['https://f/a.jpg'], actorId: 'u1' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ attached: ['p1'], notAttached: [], publishBlockers: {}, fitted: [{ postId: 'p1' }], fitNotes: [] })
    expect(fitPostMedia).toHaveBeenCalledWith({ workspaceId: 'ws1', actorId: 'u1', postIds: ['p1'], mode: 'pad', addUrls: ['https://f/a.jpg'] })
  })

  it.each([
    [{ postIds: [], mode: 'crop', actorId: 'u1' }, 'invalid_arguments'],
    [{ postIds: ['p1'], mode: 'stretch', actorId: 'u1' }, 'invalid_arguments'],
    [{ postIds: Array.from({ length: 21 }, (_, i) => `p${i}`), mode: 'crop', actorId: 'u1' }, 'too_many_posts'],
  ])('refuses %j', async (body, code) => {
    const res = await call(body)
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe(code)
  })

  it('refuses an actor outside the workspace', async () => {
    ;(isWorkspaceMember as jest.Mock).mockResolvedValueOnce(false)
    expect((await call({ postIds: ['p1'], mode: 'crop', actorId: 'u2' })).status).toBe(403)
  })
})
