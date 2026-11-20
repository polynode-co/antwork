/**
 * Schedule and Post now on a saved draft (Iker, 2026-11-20: a draft keeps its
 * post id when it is scheduled or posted now).
 *
 * Until then the composer created fresh posts through /api/posts/create and
 * deleted the drafts: a draft came back as a scheduled post under a new id, its
 * details link and the id an AI held both dead. Pinned here: each draft is
 * scheduled in place through PUT /api/posts/update (the `updatePost` engine),
 * an added account is the only thing created, an account taken out of the
 * send keeps its draft, and a refused version fails alone.
 */

import { planDraftSend, type CampaignEdit } from '@/components/workspace/compose/campaign-targets'
import { saveScheduledEdit, type ScheduledEditInput } from '@/components/workspace/compose/scheduled-edit'
import { ApiResponseError } from '@/lib/client-failure'

let minted = 0
const mint = () => `minted-${++minted}`
const campaign: CampaignEdit = { campaignId: 'c1', postIdByAccount: { x1: 'px', li1: 'pli' } }

beforeEach(() => { minted = 0 })

describe('planDraftSend', () => {
  it('keeps every selected draft, creates nothing and deletes nothing', () => {
    const plan = planDraftSend(campaign, ['x1', 'li1'], mint)
    expect(plan.update.map(u => u.postId)).toEqual(['px', 'pli'])
    expect(plan.create).toEqual([])
    expect(plan.remove).toEqual([])
    expect(plan.detach).toEqual([])
    expect(plan.campaignId).toBe('c1')
  })

  it('a single draft keeps its id and stays out of any campaign', () => {
    const single: CampaignEdit = { campaignId: '', postIdByAccount: { x1: 'p1' } }
    const plan = planDraftSend(single, ['x1'], mint)
    expect(plan).toEqual({
      update: [{ accountId: 'x1', postId: 'p1', rebind: false }],
      create: [],
      remove: [],
      detach: [],
      campaignId: null,
    })
  })

  it('a single draft moved to another account is rebound in place', () => {
    const single: CampaignEdit = { campaignId: '', postIdByAccount: { x1: 'p1' } }
    expect(planDraftSend(single, ['x2'], mint).update).toEqual([{ accountId: 'x2', postId: 'p1', rebind: true }])
  })

  it('an account added in the composer is the only post created, in the same campaign', () => {
    const plan = planDraftSend(campaign, ['x1', 'li1', 'bsky1'], mint)
    expect(plan.update.map(u => u.postId)).toEqual(['px', 'pli'])
    expect(plan.create).toEqual(['bsky1'])
    expect(plan.campaignId).toBe('c1')
  })

  it('a single draft that gains an account becomes a campaign around its own id', () => {
    const single: CampaignEdit = { campaignId: '', postIdByAccount: { x1: 'p1' } }
    const plan = planDraftSend(single, ['x1', 'li1'], mint)
    expect(plan.update).toEqual([{ accountId: 'x1', postId: 'p1', rebind: false }])
    expect(plan.create).toEqual(['li1'])
    expect(plan.campaignId).toBe('minted-1')
  })

  it('an account taken out of the send keeps its draft, out of the campaign (never deleted)', () => {
    const plan = planDraftSend(campaign, ['li1'], mint)
    expect(plan.remove).toEqual([])
    expect(plan.detach).toEqual([{ accountId: 'x1', postId: 'px', campaignId: null }])
    expect(plan.campaignId).toBeNull()
  })

  it('several left-out drafts stay together under a campaign of their own', () => {
    const four: CampaignEdit = { campaignId: 'c1', postIdByAccount: { x1: 'px', li1: 'pli', th1: 'pth', bs1: 'pbs' } }
    const plan = planDraftSend(four, ['x1', 'li1'], mint)
    expect(plan.campaignId).toBe('c1')
    expect(plan.detach).toEqual([
      { accountId: 'th1', postId: 'pth', campaignId: 'minted-1' },
      { accountId: 'bs1', postId: 'pbs', campaignId: 'minted-1' },
    ])
  })
})

describe('saveScheduledEdit with draftSend', () => {
  const at = new Date('2026-12-01T10:00:00Z')

  function jsonResponse(body: unknown, status = 200) {
    return { ok: status >= 200 && status < 300, status, json: async () => body } as unknown as Response
  }

  function run(overrides: Partial<ScheduledEditInput>, refuse: Record<string, { status: number; body: unknown }> = {}) {
    const calls: { url: string; method: string; body: Record<string, unknown> }[] = []
    const fetchMock = jest.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}'))
      calls.push({ url: String(url), method: String(init?.method), body })
      if (String(url) === '/api/posts/create') {
        return jsonResponse({
          success: true,
          campaignId: body.campaignId,
          posts: body.accountIds.map((a: string) => ({ accountId: a, postId: `new-${a}`, status: 'queued', platform: 'bluesky' })),
        })
      }
      const refusal = refuse[String(body.postId)]
      if (refusal && body.status === 'scheduled') return jsonResponse(refusal.body, refusal.status)
      return jsonResponse({ success: true, postId: body.postId })
    })
    const input: ScheduledEditInput = {
      edit: campaign,
      accountIds: ['x1', 'li1'],
      text: 'Final copy',
      texts: {},
      mediaUrls: [],
      platformMetadata: {},
      userTags: [],
      socialAccounts: [{ id: 'x1', platform: 'x' }, { id: 'li1', platform: 'linkedin' }, { id: 'bsky1', platform: 'bluesky' }],
      stored: { px: { status: 'draft' }, pli: { status: 'draft' } },
      wanted: at,
      fallback: null,
      userId: 'u1',
      workspaceId: 'ws1',
      token: 't',
      fetch: fetchMock as unknown as typeof fetch,
      mintCampaignId: mint,
      draftSend: true,
      ...overrides,
    }
    return { calls, promise: saveScheduledEdit(input) }
  }

  it('schedules each draft in place: status scheduled at the chosen time, same ids, no create, no delete', async () => {
    const { calls, promise } = run({})
    const result = await promise
    expect(calls.map(c => `${c.method} ${c.url}`)).toEqual(['PUT /api/posts/update', 'PUT /api/posts/update'])
    expect(calls.map(c => c.body.postId)).toEqual(['px', 'pli'])
    for (const call of calls) {
      expect(call.body.status).toBe('scheduled')
      expect(call.body.scheduledFor).toBe(at.toISOString())
      expect(call.body.campaignId).toBe('c1')
    }
    expect(result.updated.map(u => u.postId)).toEqual(['px', 'pli'])
    expect(result.rejected).toEqual([])
    expect(result.edit).toEqual(campaign)
  })

  it('a version refused fails alone: the other is still scheduled and nothing throws', async () => {
    const { promise } = run({}, { px: { status: 429, body: { error: 'X daily limit reached', code: 'daily_cap_reached' } } })
    const result = await promise
    expect(result.updated.map(u => u.postId)).toEqual(['pli'])
    expect(result.rejected).toHaveLength(1)
    expect(result.rejected[0]).toMatchObject({ accountId: 'x1', postId: 'px' })
    expect(result.rejected[0].error.code).toBe('daily_cap_reached')
    // Still a version of the post, under its id, for the next send.
    expect(result.edit.postIdByAccount.x1).toBe('px')
  })

  it('every version refused throws the first refusal, with its code', async () => {
    const quota = { status: 429, body: { error: 'Out of posts', code: 'post_quota_exceeded' } }
    const { promise } = run({}, { px: quota, pli: quota })
    await expect(promise).rejects.toBeInstanceOf(ApiResponseError)
    await promise.catch((error: ApiResponseError) => expect(error.code).toBe('post_quota_exceeded'))
  })

  it('an added account is created scheduled, alone, in the same campaign', async () => {
    const { calls, promise } = run({ accountIds: ['x1', 'li1', 'bsky1'] })
    await promise
    const create = calls.find(c => c.url === '/api/posts/create')!
    expect(create.body.accountIds).toEqual(['bsky1'])
    expect(create.body.campaignId).toBe('c1')
    expect(create.body.status).toBe('scheduled')
    expect(calls.filter(c => c.url === '/api/posts/create')).toHaveLength(1)
  })

  it('a removed account keeps its draft: no delete, only taken out of the campaign', async () => {
    const { calls, promise } = run({ accountIds: ['li1'] })
    await promise
    expect(calls.some(c => c.method === 'DELETE')).toBe(false)
    const detach = calls.find(c => c.body.postId === 'px')!
    expect(detach.body).toEqual({ postId: 'px', userId: 'u1', campaignId: null })
    const sent = calls.find(c => c.body.postId === 'pli')!
    expect(sent.body.status).toBe('scheduled')
    expect(sent.body.campaignId).toBeNull()
  })

  it('nothing sent, nothing regrouped: a fully refused send leaves the left-out draft in place', async () => {
    const { calls, promise } = run({ accountIds: ['li1'] }, { pli: { status: 409, body: { error: 'Repeat', code: 'duplicate_post' } } })
    await expect(promise).rejects.toBeInstanceOf(ApiResponseError)
    expect(calls.some(c => c.body.postId === 'px')).toBe(false)
  })

  it('a workspace that requires approval holds the drafts in place', async () => {
    const calls: string[] = []
    const fetchMock = jest.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      calls.push(JSON.parse(String(init?.body)).postId)
      return { ok: true, status: 200, json: async () => ({ success: true, status: 'pending_approval' }) } as unknown as Response
    })
    const { promise } = run({ fetch: fetchMock as unknown as typeof fetch })
    const result = await promise
    expect(result.updated.every(u => u.pendingApproval)).toBe(true)
    expect(calls).toEqual(['px', 'pli'])
  })
})
