/**
 * Which edits of a published post reach `editPublishedPost`, on the web
 * (`POST /api/posts/[postId]/live-edit`) and MCP (the agent's update-post
 * route): text alone does; anything else is still `post_already_published`.
 */

import { NextRequest } from 'next/server'
import { POST as internalUpdate } from '@/app/api/internal/workspace/[workspaceId]/update-post/route'
import { POST as webLiveEdit } from '@/app/api/posts/[postId]/live-edit/route'
import { editPublishedPost } from '@/lib/posts/edit-published-post'

const livePost = {
  workspaceId: 'ws1',
  accountId: 'acc1',
  platform: 'linkedin',
  status: 'published',
  content: { text: 'old' },
  platformStatus: { linkedin: { status: 'success', postId: 'urn:li:share:1' } },
}

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: jest.fn(() => ({
    collection: jest.fn(() => ({ doc: jest.fn(() => ({ get: async () => ({ exists: true, data: () => livePost }) })) })),
  })),
}))
jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: jest.fn(async () => true) }))
jest.mock('@/lib/workspace-access', () => ({ isWorkspaceMember: jest.fn(async () => true) }))
jest.mock('@/lib/api-auth', () => ({ verifyAuth: jest.fn(async () => ({ userId: 'u1' })) }))
jest.mock('@/lib/api-error', () => ({ serverErrorResponse: jest.fn(async () => new Response('{}', { status: 500 })) }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn() }))
jest.mock('@/lib/posts/edit-published-post', () => ({
  editPublishedPost: jest.fn(async () => ({
    ok: true,
    postId: 'p1',
    platform: 'linkedin',
    editedAt: '2026-11-07T10:00:00.000Z',
    publishedUrl: 'https://live/1',
  })),
}))

const post = (url: string, body: unknown) =>
  new NextRequest(url, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } })

describe('live edits through the routes', () => {
  beforeEach(() => jest.clearAllMocks())

  it('MCP: text alone on a published post edits it live', async () => {
    const res = await internalUpdate(post('http://x/api/internal/workspace/ws1/update-post', { actorId: 'u1', postId: 'p1', text: 'new' }), {
      params: Promise.resolve({ workspaceId: 'ws1' }),
    })
    const body = await res.json()

    expect(editPublishedPost).toHaveBeenCalledWith(expect.objectContaining({ postId: 'p1', text: 'new', surface: 'mcp', workspaceId: 'ws1' }))
    expect(body).toEqual(expect.objectContaining({ success: true, editedLive: true, publishedUrl: 'https://live/1' }))
  })

  it('MCP: text with anything else on a published post is still refused', async () => {
    const res = await internalUpdate(
      post('http://x/api/internal/workspace/ws1/update-post', { actorId: 'u1', postId: 'p1', text: 'new', hashtags: ['ai'] }),
      { params: Promise.resolve({ workspaceId: 'ws1' }) },
    )
    const body = await res.json()

    expect(editPublishedPost).not.toHaveBeenCalled()
    expect(body.refused).toEqual(expect.objectContaining({ error: 'post_already_published' }))
    expect(body.refused.message).toContain('LinkedIn')
  })

  it('MCP: a refused live edit answers its code', async () => {
    ;(editPublishedPost as jest.Mock).mockResolvedValueOnce({ ok: false, refusal: { kind: 'unsupported', platform: 'x' } })

    const res = await internalUpdate(post('http://x/api/internal/workspace/ws1/update-post', { actorId: 'u1', postId: 'p1', text: 'new' }), {
      params: Promise.resolve({ workspaceId: 'ws1' }),
    })

    expect((await res.json()).refused).toEqual(expect.objectContaining({ error: 'edit_not_supported_on_platform', postId: 'p1' }))
  })

  it('web: saves through the engine and answers the edit', async () => {
    const res = await webLiveEdit(post('http://x/api/posts/p1/live-edit', { text: 'new' }), { params: Promise.resolve({ postId: 'p1' }) })

    expect(res.status).toBe(200)
    expect(editPublishedPost).toHaveBeenCalledWith({ postId: 'p1', actorId: 'u1', text: 'new', surface: 'web' })
    expect(await res.json()).toEqual(expect.objectContaining({ success: true, platform: 'linkedin' }))
  })

  it('web: a platform refusal is a 502 with its code', async () => {
    ;(editPublishedPost as jest.Mock).mockResolvedValueOnce({
      ok: false,
      refusal: { kind: 'platform_error', platform: 'linkedin', message: 'LinkedIn edit failed (403)' },
    })

    const res = await webLiveEdit(post('http://x/api/posts/p1/live-edit', { text: 'new' }), { params: Promise.resolve({ postId: 'p1' }) })

    expect(res.status).toBe(502)
    expect((await res.json()).code).toBe('platform_error')
  })

  it('web: a body without text is a 400', async () => {
    const res = await webLiveEdit(post('http://x/api/posts/p1/live-edit', {}), { params: Promise.resolve({ postId: 'p1' }) })

    expect(res.status).toBe(400)
    expect(editPublishedPost).not.toHaveBeenCalled()
  })
})
