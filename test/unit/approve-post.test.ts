/**
 * `approvePost` / `requestChanges` (Agency approvals), and how a held send
 * reads on the surfaces that cannot approve: the agent's publish route and the
 * REST API's send.
 *
 * The send itself (`publishPostById`, `scheduleStoredPost`) is mocked: these
 * tests are about which one an approval replays, and that its refusals reach
 * the reviewer instead of being swallowed. `approvals-gate.test.ts` covers
 * the gate those sends pass through.
 */

type Doc = Record<string, unknown>
let posts: Record<string, Doc>

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({
      doc: (id: string) => ({
        id,
        get: async () => ({ id, exists: id in posts, data: () => posts[id] }),
        update: async (fields: Doc) => {
          posts[id] = { ...posts[id], ...fields }
        },
      }),
    }),
  }),
}))
jest.mock('@/lib/billing/agency-features', () => ({ hasFeature: jest.fn(async () => true) }))
jest.mock('@/lib/workspace-access', () => ({
  canInWorkspace: jest.fn(async () => true),
  workspaceBillingOwner: jest.fn(async () => 'owner-1'),
}))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))
jest.mock('@/lib/posts/publish-post', () => ({
  publishPostById: jest.fn(),
  scheduleStoredPost: jest.fn(),
}))
jest.mock('@/lib/posts/create-posts', () => ({
  isBeyondScheduleHorizon: (d: Date) => d.getTime() > Date.now() + 30 * 24 * 60 * 60 * 1000,
}))
jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: jest.fn(async () => true) }))
jest.mock('@/lib/posts/account-guard', () => ({
  accountDispatchRefusal: jest.fn(async () => null),
  accountIssues: jest.fn(async () => []),
  postAccountId: () => 'acc-1',
  resumeCheckoutUrl: () => 'https://antwork.io/connections',
}))
jest.mock('@/lib/api-error', () => ({ serverErrorResponse: jest.fn() }))

import { approvePost, canDecideApproval, requestChanges } from '@/lib/posts/approve-post'
import { publishPostById, scheduleStoredPost } from '@/lib/posts/publish-post'
import { hasFeature } from '@/lib/billing/agency-features'
import { canInWorkspace } from '@/lib/workspace-access'
import { captureServer } from '@/lib/server-analytics'
import { PostQuotaExceededError } from '@/lib/posts/commit-post'
import { POST as internalPublish } from '@/app/api/internal/workspace/[workspaceId]/publish-post/route'
import { sendStoredPost } from '@/lib/api-v1/send'
import type { DocumentSnapshot } from 'firebase-admin/firestore'

const publish = publishPostById as jest.Mock
const schedule = scheduleStoredPost as jest.Mock
const HOUR = 60 * 60 * 1000

function held(intent: Doc): Doc {
  return {
    workspaceId: 'ws-1',
    ownerId: 'owner-1',
    platform: 'linkedin',
    status: 'pending_approval',
    approval: { state: 'pending', requestedAt: new Date(), requestedBy: 'editor-1', intent },
  }
}

const decide = { postId: 'p-1', workspaceId: 'ws-1', actor: 'admin-1', via: 'app' as const }

beforeEach(() => {
  jest.clearAllMocks()
  ;(hasFeature as jest.Mock).mockResolvedValue(true)
  ;(canInWorkspace as jest.Mock).mockResolvedValue(true)
  publish.mockImplementation(async () => ({ ok: true, platform: 'linkedin', at: new Date(), cloudTaskName: 't' }))
  schedule.mockImplementation(async ({ at }: { at: Date }) => ({ ok: true, platform: 'linkedin', at, cloudTaskName: 't' }))
})

describe('canDecideApproval', () => {
  it('needs a role that may approve and approvals on the plan', async () => {
    expect(await canDecideApproval('admin-1', 'ws-1')).toBe(true)
    ;(hasFeature as jest.Mock).mockResolvedValue(false)
    expect(await canDecideApproval('admin-1', 'ws-1')).toBe(false)
    ;(canInWorkspace as jest.Mock).mockResolvedValue(false)
    expect(await canDecideApproval('stranger', 'ws-1')).toBe(false)
  })
})

describe('approvePost', () => {
  it('schedules a post whose time is still ahead, approved before the send', async () => {
    const at = new Date(Date.now() + 3 * HOUR)
    posts = { 'p-1': held({ kind: 'at', at: at.toISOString() }) }
    const outcome = await approvePost(decide)

    expect(outcome).toMatchObject({ ok: true, sent: 'scheduled', at })
    expect(schedule).toHaveBeenCalledWith(expect.objectContaining({ postId: 'p-1', at, surface: 'approval_app' }))
    // The send saw the approval, which is what lets `commitPost` through.
    expect(schedule.mock.calls[0][0].post.approval).toMatchObject({ state: 'approved' })
    expect(publish).not.toHaveBeenCalled()
    expect(posts['p-1'].approval).toMatchObject({ state: 'approved', decidedBy: 'admin-1', decidedVia: 'app' })
    // On the author's person, so their "approved" email can trigger.
    expect(captureServer).toHaveBeenCalledWith(
      'editor-1',
      'post_approved',
      expect.objectContaining({ sent: 'scheduled', owner_id: 'owner-1', decided_by_author: false })
    )
  })

  it('publishes now when the asked-for time passed while it waited', async () => {
    posts = { 'p-1': held({ kind: 'at', at: new Date(Date.now() - HOUR).toISOString() }) }
    const outcome = await approvePost(decide)
    expect(outcome).toMatchObject({ ok: true, sent: 'published_now' })
    expect(publish).toHaveBeenCalledTimes(1)
    expect(schedule).not.toHaveBeenCalled()
  })

  it('publishes now for a "now" intent, or at the time the reviewer picks', async () => {
    posts = { 'p-1': held({ kind: 'now' }) }
    expect(await approvePost(decide)).toMatchObject({ ok: true, sent: 'published_now' })

    posts = { 'p-1': held({ kind: 'now' }) }
    const at = new Date(Date.now() + 2 * HOUR)
    expect(await approvePost({ ...decide, at })).toMatchObject({ ok: true, sent: 'scheduled', at })
  })

  it('refuses a picked time in the past', async () => {
    posts = { 'p-1': held({ kind: 'now' }) }
    const outcome = await approvePost({ ...decide, at: new Date(Date.now() - HOUR) })
    expect(outcome).toEqual({ ok: false, refusal: { kind: 'invalid_time', reason: 'past' } })
    expect(posts['p-1'].approval).toMatchObject({ state: 'pending' })
  })

  it('returns the send refusal and puts the approval back', async () => {
    posts = { 'p-1': held({ kind: 'now' }) }
    const quota = new PostQuotaExceededError({ plan: 'free', used: 3, limit: 3, cycle: { start: new Date(), end: new Date() } } as never)
    publish.mockResolvedValue({ ok: false, refusal: { kind: 'commit', error: quota } })

    const outcome = await approvePost(decide)
    expect(outcome).toEqual({ ok: false, refusal: { kind: 'send', refusal: { kind: 'commit', error: quota } } })
    expect(posts['p-1'].status).toBe('pending_approval')
    expect(posts['p-1'].approval).toMatchObject({ state: 'pending' })
    expect(captureServer).not.toHaveBeenCalled()
  })

  it('refuses a post that is not pending, and a member without approvals', async () => {
    posts = { 'p-1': { ...held({ kind: 'now' }), status: 'scheduled' } }
    expect(await approvePost(decide)).toEqual({ ok: false, refusal: { kind: 'not_pending', status: 'scheduled' } })

    posts = { 'p-1': held({ kind: 'now' }) }
    ;(hasFeature as jest.Mock).mockResolvedValue(false)
    expect(await approvePost(decide)).toEqual({ ok: false, refusal: { kind: 'forbidden' } })
  })

  it('trusts a client link caller and records it', async () => {
    ;(canInWorkspace as jest.Mock).mockResolvedValue(false)
    posts = { 'p-1': held({ kind: 'now' }) }
    const outcome = await approvePost({ ...decide, actor: 'client:link-1', via: 'client_link' })
    expect(outcome).toMatchObject({ ok: true })
    expect(publish).toHaveBeenCalledWith(expect.objectContaining({ surface: 'approval_client_link', actorId: undefined }))
    expect(posts['p-1'].approval).toMatchObject({ decidedBy: 'client:link-1', decidedVia: 'client_link' })
  })
})

describe('requestChanges', () => {
  it('hands the post back as a draft with the note', async () => {
    posts = { 'p-1': held({ kind: 'now' }) }
    const outcome = await requestChanges({ ...decide, note: '  softer hook please ' })
    expect(outcome).toEqual({ ok: true, postId: 'p-1' })
    expect(posts['p-1'].status).toBe('draft')
    expect(posts['p-1'].approval).toMatchObject({ state: 'changes_requested', note: 'softer hook please', decidedBy: 'admin-1' })
    expect(publish).not.toHaveBeenCalled()
    expect(captureServer).toHaveBeenCalledWith('editor-1', 'post_changes_requested', expect.objectContaining({ has_note: true }))
  })
})

describe('a held send on the surfaces that cannot approve', () => {
  it('the agent publish route answers success with pending_approval and its message', async () => {
    posts = { 'p-1': { workspaceId: 'ws-1', ownerId: 'owner-1', platform: 'x', status: 'draft' } }
    publish.mockResolvedValue({ ok: true, platform: 'x', at: new Date(), cloudTaskName: null, pendingApproval: true })
    const res = await internalPublish(
      { json: async () => ({ postId: 'p-1', actorId: 'editor-1' }) } as never,
      { params: Promise.resolve({ workspaceId: 'ws-1' }) },
    )
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body).toMatchObject({ success: true, postId: 'p-1', status: 'pending_approval', pendingApproval: true })
    expect(body.message).toMatch(/not scheduled or published yet/)
    expect(publish).toHaveBeenCalledWith(expect.objectContaining({ actorId: 'editor-1' }))
  })

  it('the REST send reports pendingApproval', async () => {
    posts = { 'p-1': { workspaceId: 'ws-1', ownerId: 'owner-1', platform: 'x', accountId: 'acc-1', status: 'draft' } }
    publish.mockResolvedValue({ ok: true, platform: 'x', at: new Date(), cloudTaskName: null, pendingApproval: true })
    const snap = { id: 'p-1', data: () => posts['p-1'] } as unknown as DocumentSnapshot
    expect(await sendStoredPost(snap, { kind: 'publish', actorId: 'owner-1' })).toEqual({
      ok: true,
      retried: false,
      pendingApproval: true,
    })
  })
})
