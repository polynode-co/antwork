/**
 * `createPosts` with `entries`: the shape the MCP drafts take.
 *
 * The web and API bodies (`targets` + `texts`) are pinned by
 * `posts-create-fanout.test.ts` and `api-v1-posts.test.ts`, unchanged. This
 * pins what entries add: one account several times (variants), each entry's
 * own text / hashtags / tags / settings / goal, a refused unresolved or
 * disconnected account even for a draft, idempotent ids, and `post_created`
 * fired here only for MCP drafts.
 */

import { createPosts, type ResolvedTarget } from '@/lib/posts/create-posts'
import { captureServer } from '@/lib/server-analytics'
import { EVENTS } from '@/lib/events'

const docs = new Map<string, Record<string, unknown>>()
let added = 0

jest.mock('firebase-admin/firestore', () => ({
  Timestamp: { now: () => ({ __ts: 'now' }), fromDate: (d: Date) => ({ __ts: d.toISOString() }) },
}))
jest.mock('@/lib/firebase-admin', () => {
  const adminDb = {
    collection: () => ({
      doc: (id: string) => ({
        create: jest.fn(async (data: Record<string, unknown>) => {
          if (docs.has(id)) throw Object.assign(new Error('ALREADY_EXISTS'), { code: 6 })
          docs.set(id, data)
        }),
        get: jest.fn(async () => ({ exists: docs.has(id), data: () => docs.get(id) })),
      }),
      add: jest.fn(async (data: Record<string, unknown>) => {
        const id = `auto-${++added}`
        docs.set(id, data)
        return { id }
      }),
    }),
    getAll: jest.fn(async () => []),
  }
  return { getAdminDb: () => adminDb }
})
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/services/cloud-tasks-service', () => ({ CloudTasksService: { schedulePost: jest.fn() } }))
jest.mock('@/lib/posts/commit-post', () => ({ commitPost: jest.fn(), PostQuotaExceededError: class extends Error {} }))
jest.mock('@/lib/services/token-validation-service', () => ({
  validateTokensForScheduledDate: jest.fn(),
  ensureTokensValidForScheduledDate: jest.fn(),
}))

const capture = captureServer as jest.Mock

const resolved = new Map<string, ResolvedTarget>([
  ['acc-li', { ref: 'acc-li', accountId: 'acc-li', platform: 'linkedin', label: 'Iker', active: true }],
  ['acc-yt', { ref: 'acc-yt', accountId: 'acc-yt', platform: 'youtube', label: 'Channel', active: true }],
  ['acc-off', { ref: 'acc-off', accountId: 'acc-off', platform: 'x', label: 'Old', active: false }],
  ['x', { ref: 'x', accountId: null, platform: 'x', label: 'x' }],
])

const base = {
  ownerId: 'user-1',
  workspaceId: 'ws-1',
  content: { mediaUrls: [] },
  scheduledDate: new Date('2026-10-25T09:00:00Z'),
  isDraft: true,
  publishNow: false,
  status: 'draft',
  createdVia: 'mcp' as const,
  // Drafts never reach commitPost, so the quota surface is never read.
  surface: 'internal_schedule' as const,
  resolved,
}

beforeEach(() => {
  jest.clearAllMocks()
  docs.clear()
  added = 0
})

const postCreatedCalls = () => capture.mock.calls.filter((c) => c[1] === EVENTS.POST_CREATED)

describe('createPosts entries', () => {
  it('writes one draft per entry, the same account several times, each with what is its own', async () => {
    const result = await createPosts({
      ...base,
      campaignId: 'camp-abc',
      entries: [
        { ref: 'acc-li', text: 'Version A', hashtags: [], goal: 'Educate' },
        { ref: 'acc-li', text: 'Version B', hashtags: [], userTags: [{ username: 'Acme', platform: 'linkedin', type: 'mention' }] },
        { ref: 'acc-yt', text: 'Video', hashtags: ['launch'], platformMetadata: { 'acc-yt': { privacyStatus: 'unlisted' } } },
      ],
      docIdFor: (i) => `req-${i}`,
    })

    expect(result.posts.map((p) => [p.postId, p.accountId, p.status])).toEqual([
      ['req-0', 'acc-li', 'queued'],
      ['req-1', 'acc-li', 'queued'],
      ['req-2', 'acc-yt', 'queued'],
    ])
    const [a, b, yt] = ['req-0', 'req-1', 'req-2'].map((id) => docs.get(id)!)
    expect(a).toMatchObject({ accountId: 'acc-li', platform: 'linkedin', campaignId: 'camp-abc', goal: 'Educate', status: 'draft', createdVia: 'mcp' })
    expect(a.content).toEqual({ mediaUrls: [], text: 'Version A', hashtags: [] })
    expect(b.content).toEqual({
      mediaUrls: [],
      text: 'Version B',
      hashtags: [],
      userTags: [{ username: 'Acme', platform: 'linkedin', type: 'mention' }],
    })
    expect(b.goal).toBeUndefined()
    expect(yt.content).toMatchObject({ hashtags: ['launch'] })
    expect(yt.platformMetadata).toEqual({ 'acc-yt': { privacyStatus: 'unlisted' } })
    // One doc per account binding: never the multi-platform shape.
    for (const doc of [a, b, yt]) {
      expect(doc).not.toHaveProperty('platforms')
      expect(doc).not.toHaveProperty('platformTexts')
    }
  })

  it('a target with no entry in an account-keyed map gets no metadata, never its siblings\' (2026-11-19)', async () => {
    await createPosts({
      ...base,
      targets: ['acc-li', 'acc-yt'],
      platformMetadata: { 'acc-yt': { privacyStatus: 'unlisted' } },
      docIdFor: (i) => `req-${i}`,
    })
    expect(docs.get('req-0')!).not.toHaveProperty('platformMetadata')
    expect(docs.get('req-1')!.platformMetadata).toEqual({ 'acc-yt': { privacyStatus: 'unlisted' } })
  })

  it('stores an entry\'s own media in place of the shared list (API posts[].media)', async () => {
    const own = 'https://firebasestorage.googleapis.com/v0/b/bkt/o/workspaces%2Fws-1%2Fclip.mp4?alt=media'
    await createPosts({
      ...base,
      content: { mediaUrls: ['shared.png'] },
      entries: [{ ref: 'acc-li', text: 'mine', mediaUrls: [own] }, { ref: 'acc-li', text: 'shared' }],
      docIdFor: (i) => `req-${i}`,
    })
    expect(docs.get('req-0')!.content).toMatchObject({ text: 'mine', mediaUrls: [own] })
    expect(docs.get('req-1')!.content).toMatchObject({ text: 'shared', mediaUrls: ['shared.png'] })
  })

  it('refuses an unresolved or disconnected account, drafts included, only when asked to', async () => {
    const entries = [{ ref: 'acc-off', text: 'a' }, { ref: 'x', text: 'b' }, { ref: 'acc-li', text: 'c' }]
    const strict = await createPosts({ ...base, entries, requireResolvedAccount: true })
    expect(strict.posts.map((p) => [p.ref, p.status, p.reason])).toEqual([
      ['acc-off', 'rejected', 'account_unresolved'],
      ['x', 'rejected', 'account_unresolved'],
      ['acc-li', 'queued', undefined],
    ])
    expect(docs.size).toBe(1)

    docs.clear()
    const lax = await createPosts({ ...base, createdVia: 'web', entries })
    expect(lax.queued).toHaveLength(3)
  })

  it('a retried request with the same ids returns the posts it already wrote, and writes nothing', async () => {
    const input = { ...base, entries: [{ ref: 'acc-li', text: 'Hello' }], docIdFor: (i: number) => `req-${i}` }
    const first = await createPosts(input)
    const firstDoc = docs.get('req-0')
    const again = await createPosts(input)

    expect(first.posts[0]).toMatchObject({ postId: 'req-0', status: 'queued' })
    expect(first.posts[0].existing).toBeUndefined()
    expect(again.posts[0]).toMatchObject({ postId: 'req-0', status: 'queued', existing: true })
    expect(docs.get('req-0')).toBe(firstDoc)
    expect(postCreatedCalls()).toHaveLength(1)
  })

  it('an id taken by another workspace’s post is an error, not a match', async () => {
    docs.set('req-0', { workspaceId: 'ws-2' })
    await expect(
      createPosts({ ...base, entries: [{ ref: 'acc-li', text: 'Hello' }], docIdFor: (i) => `req-${i}` })
    ).rejects.toThrow('ALREADY_EXISTS')
  })

  it('fires post_created once per MCP draft, with the properties the agent sent, on the mcp surface', async () => {
    await createPosts({
      ...base,
      campaignId: 'camp-abc',
      hasProposedTime: true,
      entries: [{ ref: 'acc-li', text: 'héllo 😀' }],
      docIdFor: () => 'req-0',
    })
    expect(postCreatedCalls()).toEqual([
      [
        'user-1',
        EVENTS.POST_CREATED,
        {
          via: 'mcp',
          platform: 'linkedin',
          workspace_id: 'ws-1',
          post_id: 'req-0',
          status: 'draft',
          scheduled: false,
          has_proposed_time: true,
          char_count: 7,
          has_campaign: true,
        },
        { setOnce: { first_post_at: expect.any(String) } },
        { surface: 'mcp' },
      ],
    ])
  })

  it('the composer and the API still fire nothing for a draft (the browser sends its own)', async () => {
    await createPosts({ ...base, createdVia: 'web', surface: 'web_create', targets: ['acc-li'], entries: undefined })
    await createPosts({ ...base, createdVia: 'api', surface: 'api_create', targets: ['acc-li'], entries: undefined })
    expect(postCreatedCalls()).toHaveLength(0)
  })
})
