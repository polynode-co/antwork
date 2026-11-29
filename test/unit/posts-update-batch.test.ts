/**
 * `PUT /api/posts/update` with `postIds`: every version of a post scheduled
 * at one time in one call (the post details page), each through the one-post
 * edit (`updatePost`) and answered alone, so a version refused for its own
 * reason does not stop the others (the fan-out rule).
 */
import { PUT } from '@/app/api/posts/update/route'
import { updatePost } from '@/lib/posts/update-post'
import { isAlreadyPublishedRefusal } from '@/lib/posts/already-published'

const posts: Record<string, Record<string, unknown>> = {
  a: { workspaceId: 'w1', status: 'draft', platform: 'slack', accountId: 's1' },
  b: { workspaceId: 'w1', status: 'draft', platform: 'slack', accountId: 's2' },
}

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: jest.fn(() => ({
    collection: jest.fn(() => ({
      doc: jest.fn((id: string) => ({ get: jest.fn(async () => ({ exists: !!posts[id], data: () => posts[id] })) })),
    })),
  })),
}))
jest.mock('@/lib/api-auth', () => ({ verifyAuthAndSubscription: jest.fn(async () => ({ userId: 'uid-1' })) }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async () => new Response('{}', { status: 500 })),
}))
jest.mock('@/lib/posts/update-post', () => ({ updatePost: jest.fn() }))

const edit = updatePost as jest.Mock
const AT = new Date(Date.now() + 86_400_000).toISOString()

const send = (body: Record<string, unknown>) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  PUT({ json: async () => body } as any)

describe('PUT /api/posts/update with postIds', () => {
  beforeEach(() => edit.mockReset())

  it('schedules each post at the one time, later posts named as still moving', async () => {
    edit.mockResolvedValue({ ok: true, cloudTaskName: 'tasks/1' })
    const res = await send({ postIds: ['a', 'b'], scheduledFor: AT, status: 'scheduled', userId: 'uid-1' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      success: true,
      results: [
        { postId: 'a', success: true },
        { postId: 'b', success: true },
      ],
    })
    expect(edit).toHaveBeenCalledTimes(2)
    expect(edit.mock.calls[0][0]).toMatchObject({ postId: 'a', status: 'scheduled', scheduledFor: new Date(AT), surface: 'web', movingPostIds: ['b'] })
    expect(edit.mock.calls[1][0]).toMatchObject({ postId: 'b', status: 'scheduled', scheduledFor: new Date(AT) })
    expect(edit.mock.calls[1][0].movingPostIds).toBeUndefined()
  })

  it('lets a refused version fail alone', async () => {
    edit
      .mockResolvedValueOnce({ ok: false, refusal: { kind: 'dispatch', refusal: { error: 'token_invalid', message: 'Reconnect Slack' } } })
      .mockResolvedValueOnce({ ok: true, cloudTaskName: 'tasks/2', pendingApproval: true })
    const res = await send({ postIds: ['a', 'b'], scheduledFor: AT, status: 'scheduled' })
    expect(res.status).toBe(200)
    expect((await res.json()).results).toEqual([
      { postId: 'a', success: false, error: 'Reconnect Slack', code: 'token_invalid' },
      { postId: 'b', success: true, status: 'pending_approval' },
    ])
  })

  it('Publish now sends every version a minute out; one over its limit is refused while the rest go (#3353)', async () => {
    posts.c = { workspaceId: 'w1', status: 'scheduled', platform: 'linkedin', accountId: 'l1' }
    edit
      .mockResolvedValueOnce({ ok: true, cloudTaskName: 'tasks/a' })
      .mockResolvedValueOnce({
        ok: false,
        refusal: { kind: 'dispatch', refusal: { error: 'over_character_limit', message: 'Over the Slack limit' } },
      })
      .mockResolvedValueOnce({ ok: true, cloudTaskName: 'tasks/c' })
    const soon = new Date(Date.now() + 60_000).toISOString()
    const res = await send({ postIds: ['a', 'b', 'c'], scheduledFor: soon, status: 'scheduled' })
    expect(res.status).toBe(200)
    expect((await res.json()).results).toEqual([
      { postId: 'a', success: true },
      { postId: 'b', success: false, error: 'Over the Slack limit', code: 'over_character_limit' },
      { postId: 'c', success: true },
    ])
    // The scheduled version goes through the same edit as the drafts.
    expect(edit.mock.calls[2][0]).toMatchObject({ postId: 'c', status: 'scheduled', scheduledFor: new Date(soon) })
    delete posts.c
  })

  it('answers the first refusal when none moved', async () => {
    edit.mockResolvedValue({ ok: false, refusal: { kind: 'schedule_in_past', at: new Date() } })
    const res = await send({ postIds: ['a', 'b'], scheduledFor: AT, status: 'scheduled' })
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.success).toBe(false)
    expect(body.error).toBe('Scheduled time must be in the future')
    expect(body.code).toBe('schedule_in_past')
    expect(body.results).toHaveLength(2)
  })

  it('Publish now on a device an hour slow: the server picks one time, a minute out on its own clock (#3526)', async () => {
    edit.mockResolvedValue({ ok: true, cloudTaskName: 'tasks/1' })
    const deviceTime = new Date(Date.now() - 3_600_000 + 60_000).toISOString()
    const before = Date.now()
    const res = await send({ postIds: ['a', 'b'], publishNow: true, scheduledFor: deviceTime, status: 'scheduled' })
    const after = Date.now()
    expect(res.status).toBe(200)
    const [first, second] = edit.mock.calls.map((call) => call[0].scheduledFor as Date)
    expect(first.getTime()).toBeGreaterThanOrEqual(before + 60_000)
    expect(first.getTime()).toBeLessThanOrEqual(after + 60_000)
    // Every version at the same time, not each its own.
    expect(second.getTime()).toBe(first.getTime())
  })

  it("keeps the first refusal's code when none moved, so the browser can offer the upgrade (#3484)", async () => {
    edit.mockResolvedValue({
      ok: false,
      refusal: { kind: 'quota', error: { quota: { limit: 10, used: 10, plan: 'Free', cycle: { start: new Date('2026-11-01T00:00:00Z'), end: new Date('2026-12-01T00:00:00Z') } } } },
    })
    const res = await send({ postIds: ['a', 'b'], scheduledFor: AT, status: 'scheduled' })
    expect(res.status).toBe(429)
    const body = await res.json()
    expect(body).toMatchObject({ success: false, code: 'post_quota_exceeded' })
    expect(body.error).toContain('Upgrade')
    expect(body.results.map((r: { code?: string }) => r.code)).toEqual(['post_quota_exceeded', 'post_quota_exceeded'])
  })

  it('keeps going past a post that throws', async () => {
    edit.mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce({ ok: true, cloudTaskName: 'tasks/3' })
    const res = await send({ postIds: ['a', 'b'], scheduledFor: AT, status: 'scheduled' })
    expect(res.status).toBe(200)
    expect((await res.json()).results.map((r: { success: boolean }) => r.success)).toEqual([false, true])
  })

  it('Publish now on one post takes the server time, never the device one (#3526)', async () => {
    edit.mockResolvedValue({ ok: true, cloudTaskName: 'tasks/1' })
    const before = Date.now()
    const res = await send({ postId: 'a', publishNow: true, status: 'scheduled' })
    expect(res.status).toBe(200)
    const at = edit.mock.calls[0][0].scheduledFor as Date
    expect(at.getTime()).toBeGreaterThanOrEqual(before + 60_000)
    expect(at.getTime()).toBeLessThanOrEqual(Date.now() + 60_000)
  })

  it('a past time on one post is refused with a code', async () => {
    edit.mockResolvedValue({ ok: false, refusal: { kind: 'schedule_in_past', at: new Date() } })
    const res = await send({ postId: 'a', scheduledFor: new Date(Date.now() - 60_000).toISOString(), status: 'scheduled' })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Scheduled time must be in the future', code: 'schedule_in_past' })
  })

  // The page that sent it was showing a stale copy; the code is how it knows
  // to read the post again rather than say "try again" (#3613).
  it('a post that already published is refused with a code, alone and in a batch', async () => {
    edit.mockResolvedValue({ ok: false, refusal: { kind: 'published' } })
    const one = await send({ postId: 'a', publishNow: true })
    expect(one.status).toBe(403)
    const body = await one.json()
    expect(body).toEqual({ error: 'Cannot edit posts that have been published', code: 'post_already_published' })
    expect(isAlreadyPublishedRefusal(body)).toBe(true)

    const many = await send({ postIds: ['a', 'b'], publishNow: true, status: 'scheduled' })
    const batch = await many.json()
    expect(batch.results[0]).toMatchObject({ success: false, code: 'post_already_published' })
    expect(isAlreadyPublishedRefusal(batch)).toBe(true)
    expect(isAlreadyPublishedRefusal({ error: 'Over the limit', code: 'post_quota_exceeded' })).toBe(false)
  })

  it('refuses edits that are not a move in time', async () => {
    const res = await send({ postIds: ['a'], content: { text: 'x' }, scheduledFor: AT })
    expect(res.status).toBe(400)
    expect(edit).not.toHaveBeenCalled()
    expect((await send({ postIds: [] })).status).toBe(400)
    expect((await send({ postIds: Array.from({ length: 11 }, (_, i) => `p${i}`), scheduledFor: AT })).status).toBe(400)
  })
})
