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

import type { ScheduledPost } from '@/types/database'
import {
  addedTargetsBody,
  campaignSiblings,
  hydrateCampaign,
  loadedSetIsScheduled,
  storedTextsOf,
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

  it('says publishNow on every request, so the server sets the time and a slow device clock is not refused (#3526)', async () => {
    const at = new Date('2026-12-01T10:00:00Z')
    // A device an hour behind: its "a minute out" is already past on the server.
    const slow = publishNowTime(new Date(Date.now() - 3_600_000))
    const calls: { url: string; body: Record<string, unknown> }[] = []
    const fetchMock = jest.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}'))
      calls.push({ url: String(url), body })
      if (String(url) === '/api/posts/create') {
        return { ok: true, status: 200, json: async () => ({ success: true, posts: [{ accountId: 'bsky1', postId: 'new-bsky1', status: 'queued' }] }) } as unknown as Response
      }
      return { ok: true, status: 200, json: async () => ({ success: true }) } as unknown as Response
    })
    await saveScheduledEdit({
      edit: campaign,
      accountIds: ['x1', 'li1', 'bsky1'],
      text: 'Now',
      texts: {},
      mediaUrls: [],
      platformMetadata: {},
      userTags: [],
      socialAccounts: [{ id: 'x1', platform: 'x' }, { id: 'li1', platform: 'linkedin' }, { id: 'bsky1', platform: 'bluesky' }],
      stored: { px: { status: 'scheduled', scheduledFor: at }, pli: { status: 'scheduled', scheduledFor: at } },
      wanted: slow,
      fallback: at,
      userId: 'u1',
      workspaceId: 'ws1',
      token: 't',
      fetch: fetchMock as unknown as typeof fetch,
      mintCampaignId: mint,
      publishNow: true,
    })
    expect(calls.map(c => c.url)).toEqual(['/api/posts/update', '/api/posts/update', '/api/posts/create'])
    expect(calls.every(c => c.body.publishNow === true)).toBe(true)
  })

  it('a plain save never says publishNow', async () => {
    const calls: Record<string, unknown>[] = []
    const fetchMock = jest.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      calls.push(JSON.parse(String(init?.body ?? '{}')))
      return { ok: true, status: 200, json: async () => ({ success: true }) } as unknown as Response
    })
    const at = new Date('2026-12-01T10:00:00Z')
    await saveScheduledEdit({
      edit: campaign,
      accountIds: ['x1', 'li1'],
      text: 'Later',
      texts: {},
      mediaUrls: [],
      platformMetadata: {},
      userTags: [],
      socialAccounts: [{ id: 'x1', platform: 'x' }, { id: 'li1', platform: 'linkedin' }],
      stored: { px: { status: 'scheduled', scheduledFor: at }, pli: { status: 'scheduled', scheduledFor: at } },
      wanted: new Date('2026-12-02T10:00:00Z'),
      fallback: at,
      userId: 'u1',
      workspaceId: 'ws1',
      token: 't',
      fetch: fetchMock as unknown as typeof fetch,
      mintCampaignId: mint,
    })
    expect(calls.some(c => 'publishNow' in c)).toBe(false)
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

/**
 * The sequence: a scheduled post with an X version (the
 * shared copy, a thread part) and a LinkedIn page version (its own copy, a
 * first comment), opened from the page's version. The user took the page
 * off, picked their personal LinkedIn account and pressed Update. The new
 * personal post was created with the removed page's copy and the X version's
 * `threadParts`. Separately, the personal account's own scheduled post
 * (another campaign) and a Threads post went to draft: by two "Move to draft"
 * clicks on their post pages (each a POST /api/posts/disapprove), not by the
 * composer. Pinned:
 * the composer's save never touches them either.
 */
describe('swapping an account on a scheduled post', () => {
  const at = new Date('2026-11-23T09:00:00Z')
  const SHARED = 'Black Friday at Antwork: half off your first year on any yearly plan.'
  const PAGE_COPY = 'Black Friday: 50% off your first year of Antwork. From November 23 to 30, every yearly plan.'
  const LINK = 'https://antwork.io/pricing'

  const post = (over: Record<string, unknown>): ScheduledPost => ({
    workspaceId: 'ws1',
    status: 'scheduled',
    scheduledFor: at,
    ...over,
  }) as unknown as ScheduledPost

  const xVersion = post({ id: 'AdJg', accountId: 'xAcc', platform: 'x', campaignId: 'c-bf', content: { text: SHARED, mediaUrls: [] }, platformMetadata: { xAcc: { threadParts: [LINK] } } })
  const pageVersion = post({ id: 'jDpo', accountId: 'liPage', platform: 'linkedin', campaignId: 'c-bf', content: { text: PAGE_COPY, mediaUrls: [] }, platformMetadata: { liPage: { firstComment: LINK } } })
  const personalPost = post({ id: 'nusd', accountId: 'liMe', platform: 'linkedin', campaignId: 'c-me', content: { text: 'my own scheduled post', mediaUrls: [] } })
  const threadsPost = post({ id: '736c', accountId: 'thAcc', platform: 'threads', campaignId: 'c-th', content: { text: 'threads post', mediaUrls: [] } })
  const all = [xVersion, pageVersion, personalPost, threadsPost]

  function jsonResponse(body: unknown) {
    return { ok: true, status: 200, json: async () => body } as unknown as Response
  }

  async function update(platformMetadata: Record<string, Record<string, unknown>>) {
    // Opened from the page's version: the tie goes to the clicked post, so the
    // page's copy loads as the shared body and the X copy as a fork.
    const siblings = campaignSiblings(pageVersion, all)
    const hydrated = hydrateCampaign(pageVersion, siblings)
    expect(hydrated.content).toBe(PAGE_COPY)
    expect(hydrated.forkedTexts).toEqual({ xAcc: SHARED })

    // Page off, personal account on.
    const calls: { url: string; method: string; body: Record<string, unknown> }[] = []
    const fetchMock = jest.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}'))
      calls.push({ url: String(url), method: String(init?.method), body })
      if (String(url) === '/api/posts/create') {
        return jsonResponse({ success: true, posts: body.accountIds.map((a: string) => ({ accountId: a, postId: `new-${a}`, status: 'queued' })) })
      }
      return jsonResponse({ success: true })
    })
    const texts = storedTextsOf(hydrated.edit, all)
    const stored: ScheduledEditInput['stored'] = {}
    for (const p of siblings) stored[p.id] = { status: p.status, scheduledFor: p.scheduledFor as Date, text: texts[p.id] }
    await saveScheduledEdit({
      edit: hydrated.edit,
      accountIds: ['xAcc', 'liMe'],
      text: hydrated.content,
      texts: hydrated.forkedTexts,
      mediaUrls: [],
      platformMetadata,
      userTags: [],
      socialAccounts: [{ id: 'xAcc', platform: 'x' }, { id: 'liPage', platform: 'linkedin' }, { id: 'liMe', platform: 'linkedin' }, { id: 'thAcc', platform: 'threads' }],
      stored,
      wanted: null,
      fallback: at,
      userId: 'u1',
      workspaceId: 'ws1',
      token: 't',
      fetch: fetchMock as unknown as typeof fetch,
      mintCampaignId: () => 'minted',
    })
    return calls
  }

  it('the same account\'s post in another campaign, and the Threads post, are not part of the set', () => {
    expect(campaignSiblings(pageVersion, all).map(p => p.id).sort()).toEqual(['AdJg', 'jDpo'])
  })

  it('the new account starts from the shared copy, never the removed page\'s, and carries no other account\'s settings', async () => {
    const calls = await update({ xAcc: { threadParts: [LINK] } })
    const create = calls.find(c => c.url === '/api/posts/create')!
    expect(create.body).toMatchObject({ accountIds: ['liMe'], campaignId: 'c-bf', status: 'scheduled' })
    expect(create.body.texts).toEqual({ liMe: SHARED })
    expect(create.body.platformMetadata).toBeUndefined()
    // The X version is written over with its own copy and its own thread part only.
    const put = calls.find(c => c.method === 'PUT')!
    expect(put.body).toMatchObject({ postId: 'AdJg', content: { text: SHARED }, platformMetadata: { xAcc: { threadParts: [LINK] } } })
    expect(put.body.status).toBeUndefined()
  })

  it('the new account\'s own first comment is the only setting it gets', async () => {
    const calls = await update({ xAcc: { threadParts: [LINK] }, liMe: { firstComment: LINK } })
    expect(calls.find(c => c.url === '/api/posts/create')!.body.platformMetadata).toEqual({ liMe: { firstComment: LINK } })
  })

  it('only the removed page\'s post is deleted; nothing is unscheduled, and the other posts are never touched', async () => {
    const calls = await update({ xAcc: { threadParts: [LINK] } })
    expect(calls.map(c => `${c.method} ${c.url}`)).toEqual(['PUT /api/posts/update', 'POST /api/posts/create', 'DELETE /api/posts/delete'])
    expect(calls.find(c => c.method === 'DELETE')!.body.postId).toBe('jDpo')
    expect(calls.some(c => c.url.includes('disapprove') || c.url.includes('/api/posts/draft'))).toBe(false)
    const touched = calls.map(c => c.body.postId).filter(Boolean)
    expect(touched).not.toContain('nusd')
    expect(touched).not.toContain('736c')
    expect(calls.every(c => c.body.status === undefined || c.body.status === 'scheduled')).toBe(true)
  })
})

describe('addedTargetsBody', () => {
  const base = { added: ['new1'], kept: ['x1'], text: 'Shared', texts: {}, removedTexts: [], platformMetadata: {} }

  it('an added account follows the shared body when a kept account does', () => {
    expect(addedTargetsBody({ ...base, removedTexts: ['Shared'] }).texts).toEqual({ new1: 'Shared' })
  })

  it('its own fork wins', () => {
    expect(addedTargetsBody({ ...base, texts: { new1: 'Mine' } }).texts).toEqual({ new1: 'Mine' })
  })

  it('a shared body that is only a removed account\'s copy is not inherited', () => {
    expect(addedTargetsBody({ ...base, texts: { x1: 'X copy' }, text: 'Page copy', removedTexts: ['Page copy'] }).texts)
      .toEqual({ new1: 'X copy' })
  })

  it('a shared body the user edited after the removal is used', () => {
    expect(addedTargetsBody({ ...base, texts: { x1: 'X copy' }, text: 'Rewritten', removedTexts: ['Page copy'] }).texts)
      .toEqual({ new1: 'Rewritten' })
  })

  it('metadata: only the added account\'s own entry', () => {
    expect(addedTargetsBody({ ...base, platformMetadata: { x1: { threadParts: ['l'] }, new1: { firstComment: 'c' } } }).platformMetadata)
      .toEqual({ new1: { firstComment: 'c' } })
    expect(addedTargetsBody({ ...base, platformMetadata: { x1: { threadParts: ['l'] } } }).platformMetadata).toEqual({})
  })
})
