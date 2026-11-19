/**
 * Editing a scheduled post in the composer.
 *
 * Until 2026-11-19 a scheduled post opened read-only; editing it meant
 * Unschedule, and the send then created every version again (new ids, a new
 * campaign) and deleted the old ones. In prd that split one post into
 * several campaigns, and the create was refused as a repeat of the X version
 * still scheduled. Pinned here: the save plan writes the same documents over,
 * an added account joins the same campaign, a removed one deletes only its
 * own post, and nothing is unscheduled.
 */

import {
  loadedSetIsScheduled,
  planScheduledEdit,
  publishNowTime,
  scheduledEditTiming,
  type CampaignEdit,
} from '@/components/workspace/compose/campaign-targets'
import { saveScheduledEdit, type ScheduledEditInput } from '@/components/workspace/compose/scheduled-edit'

const mint = () => 'minted-campaign'
const campaign: CampaignEdit = { campaignId: 'c1', postIdByAccount: { x1: 'px', li1: 'pli' } }

describe('planScheduledEdit', () => {
  it('updates every kept target in place, in its own campaign', () => {
    const plan = planScheduledEdit(campaign, ['x1', 'li1'], mint)
    expect(plan.update).toEqual([
      { accountId: 'x1', postId: 'px', rebind: false },
      { accountId: 'li1', postId: 'pli', rebind: false },
    ])
    expect(plan.create).toEqual([])
    expect(plan.remove).toEqual([])
    expect(plan.campaignId).toBe('c1')
  })

  it('an added account creates one post in the same campaign', () => {
    const plan = planScheduledEdit(campaign, ['x1', 'li1', 'bsky1'], mint)
    expect(plan.update.map(u => u.postId)).toEqual(['px', 'pli'])
    expect(plan.create).toEqual(['bsky1'])
    expect(plan.campaignId).toBe('c1')
  })

  it('a removed account deletes only its own post', () => {
    const three: CampaignEdit = { campaignId: 'c1', postIdByAccount: { x1: 'px', li1: 'pli', th1: 'pth' } }
    const plan = planScheduledEdit(three, ['x1', 'li1'], mint)
    expect(plan.remove).toEqual([{ accountId: 'th1', postId: 'pth' }])
    expect(plan.update.map(u => u.postId)).toEqual(['px', 'pli'])
    expect(plan.campaignId).toBe('c1')
  })

  it('down to one target, the survivor leaves the campaign', () => {
    expect(planScheduledEdit(campaign, ['x1'], mint).campaignId).toBeNull()
  })

  it('a single post moved to another account is rebound, not recreated', () => {
    const single: CampaignEdit = { campaignId: '', postIdByAccount: { x1: 'p1' } }
    expect(planScheduledEdit(single, ['x2'], mint)).toEqual({
      update: [{ accountId: 'x2', postId: 'p1', rebind: true }],
      create: [],
      remove: [],
      campaignId: null,
    })
  })

  it('a single post that gains an account becomes a campaign', () => {
    const single: CampaignEdit = { campaignId: '', postIdByAccount: { x1: 'p1' } }
    const plan = planScheduledEdit(single, ['x1', 'li1'], mint)
    expect(plan.update).toEqual([{ accountId: 'x1', postId: 'p1', rebind: false }])
    expect(plan.create).toEqual(['li1'])
    expect(plan.campaignId).toBe('minted-campaign')
  })
})

describe('scheduledEditTiming', () => {
  const at = new Date('2026-12-01T10:00:00Z')
  it('a scheduled post at the same minute sends no time, so its task stays', () => {
    expect(scheduledEditTiming({ status: 'scheduled', scheduledFor: new Date('2026-12-01T10:00:30Z') }, at, null)).toEqual({})
    expect(scheduledEditTiming({ status: 'scheduled', scheduledFor: at }, null, null)).toEqual({})
  })
  it('a moved time is sent alone: the post stays scheduled and its task moves', () => {
    const later = new Date('2026-12-01T11:00:00Z')
    expect(scheduledEditTiming({ status: 'scheduled', scheduledFor: at }, later, null)).toEqual({ scheduledFor: later.toISOString() })
  })
  it('a draft version is scheduled with the rest', () => {
    expect(scheduledEditTiming({ status: 'draft' }, null, at)).toEqual({ status: 'scheduled', scheduledFor: at.toISOString() })
  })
})

describe('saveScheduledEdit', () => {
  const at = new Date('2026-12-01T10:00:00Z')

  function jsonResponse(body: unknown, status = 200) {
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => body,
    } as unknown as Response
  }

  function run(overrides: Partial<ScheduledEditInput>) {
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
      return jsonResponse({ success: true })
    })
    const input: ScheduledEditInput = {
      edit: campaign,
      accountIds: ['x1', 'li1'],
      text: 'Edited copy',
      texts: {},
      mediaUrls: [],
      platformMetadata: {},
      userTags: [],
      socialAccounts: [{ id: 'x1', platform: 'x' }, { id: 'li1', platform: 'linkedin' }, { id: 'bsky1', platform: 'bluesky' }],
      stored: { px: { status: 'scheduled', scheduledFor: at }, pli: { status: 'scheduled', scheduledFor: at } },
      wanted: at,
      fallback: at,
      userId: 'u1',
      workspaceId: 'ws1',
      token: 't',
      fetch: fetchMock as unknown as typeof fetch,
      mintCampaignId: mint,
      ...overrides,
    }
    return { calls, promise: saveScheduledEdit(input) }
  }

  it('saving a scheduled campaign only updates its documents: no unschedule, no create, no delete', async () => {
    const { calls, promise } = run({})
    const result = await promise
    expect(calls.map(c => `${c.method} ${c.url}`)).toEqual(['PUT /api/posts/update', 'PUT /api/posts/update'])
    expect(calls.some(c => c.url.includes('disapprove'))).toBe(false)
    expect(calls.map(c => c.body.postId)).toEqual(['px', 'pli'])
    for (const call of calls) {
      expect(call.body.campaignId).toBe('c1')
      // Same minute: no status and no time, so the posts stay scheduled on their tasks.
      expect(call.body.status).toBeUndefined()
      expect(call.body.scheduledFor).toBeUndefined()
      expect((call.body.content as { text: string }).text).toBe('Edited copy')
    }
    expect(result.edit).toEqual(campaign)
  })

  it('a new time reschedules the same documents', async () => {
    const later = new Date('2026-12-02T09:00:00Z')
    const { calls, promise } = run({ wanted: later })
    await promise
    expect(calls).toHaveLength(2)
    expect(calls.every(c => c.body.scheduledFor === later.toISOString() && c.body.status === undefined)).toBe(true)
  })

  it('an added account is created scheduled, in the same campaign, at the same time', async () => {
    const { calls, promise } = run({ accountIds: ['x1', 'li1', 'bsky1'] })
    const result = await promise
    const create = calls.find(c => c.url === '/api/posts/create')!
    expect(create.body).toMatchObject({ accountIds: ['bsky1'], campaignId: 'c1', status: 'scheduled', scheduledFor: at.toISOString() })
    expect(calls.filter(c => c.method === 'DELETE')).toEqual([])
    expect(calls.some(c => c.url.includes('disapprove'))).toBe(false)
    expect(result.edit.postIdByAccount).toEqual({ x1: 'px', li1: 'pli', bsky1: 'new-bsky1' })
  })

  it('a removed account deletes its own post and nothing else', async () => {
    const { calls, promise } = run({ accountIds: ['x1'] })
    const result = await promise
    expect(calls.filter(c => c.method === 'DELETE').map(c => c.body.postId)).toEqual(['pli'])
    expect(calls.find(c => c.method === 'PUT')!.body.campaignId).toBeNull()
    expect(result.edit.postIdByAccount).toEqual({ x1: 'px' })
  })

  it("a refusal stops the save with the route's own message", async () => {
    const fetchMock = jest.fn(async () => jsonResponse({ error: 'This repeats a post already on this X account.', code: 'duplicate_post' }, 409))
    const { promise } = run({ fetch: fetchMock as unknown as typeof fetch })
    await expect(promise).rejects.toMatchObject({ message: 'This repeats a post already on this X account.', code: 'duplicate_post' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('Post now on a scheduled post: the same documents, in place', () => {
  // Until 2026-11-19 "Post now" on a scheduled post created fresh copies and
  // deleted the scheduled ones, so every id changed, and the browser named
  // the old ones for the posting guards to leave out (`replacesPostIds`).
  it('publishNowTime is a minute out, as the post page publishes', () => {
    const now = new Date('2026-12-01T10:00:00Z')
    expect(publishNowTime(now).toISOString()).toBe('2026-12-01T10:01:00.000Z')
  })

  it('writes the edit and the new time over each document: no create, no delete, ids kept', async () => {
    const at = new Date('2026-12-01T10:00:00Z')
    const now = publishNowTime(new Date('2026-11-30T08:00:00Z'))
    const calls: { url: string; method: string; body: Record<string, unknown> }[] = []
    const fetchMock = jest.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}'))
      calls.push({ url: String(url), method: String(init?.method), body })
      // The workspace requires approval for the LinkedIn version's send.
      return { ok: true, status: 200, json: async () => ({ success: true, ...(body.postId === 'pli' ? { status: 'pending_approval' } : {}) }) } as unknown as Response
    })
    const result = await saveScheduledEdit({
      edit: campaign,
      accountIds: ['x1', 'li1'],
      text: 'Edited before it goes',
      texts: {},
      mediaUrls: [],
      platformMetadata: {},
      userTags: [],
      socialAccounts: [{ id: 'x1', platform: 'x' }, { id: 'li1', platform: 'linkedin' }],
      stored: { px: { status: 'scheduled', scheduledFor: at }, pli: { status: 'draft' } },
      wanted: now,
      fallback: at,
      userId: 'u1',
      workspaceId: 'ws1',
      token: 't',
      fetch: fetchMock as unknown as typeof fetch,
      mintCampaignId: mint,
    })
    expect(calls.map(c => `${c.method} ${c.url} ${c.body.postId}`)).toEqual([
      'PUT /api/posts/update px',
      'PUT /api/posts/update pli',
    ])
    expect(calls[0].body).toMatchObject({ scheduledFor: now.toISOString(), content: { text: 'Edited before it goes' } })
    expect(calls[0].body.status).toBeUndefined()
    // A draft version goes out with the rest.
    expect(calls[1].body).toMatchObject({ status: 'scheduled', scheduledFor: now.toISOString() })
    expect(calls.some(c => 'replacesPostIds' in c.body)).toBe(false)
    expect(result.edit).toEqual(campaign)
    expect(result.updated).toEqual([
      { accountId: 'x1', postId: 'px' },
      { accountId: 'li1', postId: 'pli', pendingApproval: true },
    ])
  })
})

describe('loadedSetIsScheduled', () => {
  it('the loaded post itself is scheduled', () => {
    expect(loadedSetIsScheduled('scheduled', null, [])).toBe(true)
  })
  it('a campaign opened from its draft version, with a scheduled sibling', () => {
    expect(loadedSetIsScheduled('draft', campaign, [{ id: 'px', status: 'scheduled' }, { id: 'pli', status: 'draft' }])).toBe(true)
  })
  it('drafts only: the fresh-send path, which no guard needs to skip', () => {
    expect(loadedSetIsScheduled('draft', campaign, [{ id: 'px', status: 'draft' }, { id: 'pli', status: 'draft' }])).toBe(false)
    expect(loadedSetIsScheduled('draft', null, [{ id: 'other', status: 'scheduled' }])).toBe(false)
    expect(loadedSetIsScheduled('failed', null, [])).toBe(false)
  })
})
