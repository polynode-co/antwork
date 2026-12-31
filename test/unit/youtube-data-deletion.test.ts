/**
 * YouTube data is gone within seven days of each event that ends the right to
 * keep it: a disconnect, a workspace deletion, access revoked at Google, a
 * data deletion request and an account deletion. A deletion that fails is
 * reported and tried again until it finishes, and a reconnect calls off only
 * the ones the person did not ask for.
 */
import { NextRequest } from 'next/server'
import type { MemoryFirestore } from '../utils/memory-firestore'

// Built inside the factory: modules read `getAdminDb()` while they load.
jest.mock('@/lib/firebase-admin', () => {
  const { MemoryFirestore: Store } = jest.requireActual('../utils/memory-firestore')
  const store = new Store()
  const files = new Set<string>()
  const storage = { down: false }
  const file = (name: string) => ({
    name,
    delete: async () => {
      if (storage.down) throw new Error('storage unavailable')
      files.delete(name)
    },
  })
  return {
    getAdminDb: () => store,
    adminDb: store,
    files,
    storage,
    getAdminAuth: () => ({
      getUser: async () => ({ metadata: { creationTime: '2026-01-01T00:00:00Z' } }),
      deleteUser: async () => undefined,
    }),
    getAdminStorage: () => ({
      bucket: () => ({
        file,
        getFiles: async ({ prefix }: { prefix: string }) => [[...files].filter((f) => f.startsWith(prefix)).map(file)],
      }),
    }),
  }
})
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))
jest.mock('@/lib/social-connect-analytics', () => ({ captureSocialAccountDisconnected: jest.fn(async () => undefined) }))
jest.mock('@/lib/socials/draft-stranded-posts', () => ({ draftScheduledPostsForAccount: jest.fn(async () => 0) }))
jest.mock('@/lib/webhooks/emit', () => ({ emitAccountEvent: jest.fn(async () => undefined) }))
jest.mock('@/lib/billing/account-subscription', () => ({ syncAccountQuantity: jest.fn(async () => ({ changed: false })) }))
jest.mock('@/lib/billing/pro-subscription', () => ({ enforcePlanAccountLimit: jest.fn(async () => undefined) }))
jest.mock('@/lib/admin-notice', () => ({ sendAdminNotice: jest.fn(async () => undefined) }))
jest.mock('@/lib/workspace-hard-delete', () => ({ hardDeleteWorkspace: jest.fn(async () => undefined) }))
jest.mock('@/services/cloud-tasks-service', () => ({ CloudTasksService: { cancelScheduledPost: jest.fn() } }))
jest.mock('@/services/email-service', () => ({ EmailService: { sendDataDeletionConfirmation: jest.fn(async () => undefined) } }))
jest.mock('@/services/subscription-service', () => ({ SubscriptionService: { getUserSubscription: jest.fn(async () => null) } }))
jest.mock('@/lib/api-auth', () => ({
  verifyAuth: jest.fn(async () => ({ userId: 'owner' })),
  verifyAuthOrRespond: jest.fn(async () => ({ userId: 'owner' })),
}))

import { Timestamp } from 'firebase-admin/firestore'
import { POST as disconnect } from '@/app/api/socials/[accountId]/disconnect/route'
import { DELETE as deleteWorkspace } from '@/app/api/workspace/[workspaceId]/route'
import { POST as deleteAccount } from '@/app/api/user/delete-account/route'
import { GET as openLink, POST as confirmRequest } from '@/app/api/data-deletion-request/verify/route'
import { POST as processRequest } from '@/app/api/admin/data-deletion-request/[confirmationCode]/process/route'
import { refreshYouTubeToken } from '@/lib/platforms/youtube/token'
import { isReconnectTarget } from '@/lib/socials/reauth-target'
import { sendAdminNotice } from '@/lib/admin-notice'
import { reportServerError } from '@/lib/server-error-reporting'
import { hardDeleteWorkspace } from '@/lib/workspace-hard-delete'
import { reconnectedYouTubeFields } from '@/lib/youtube-data/stamp'
import { stampRevokedChannels, sweepYouTubeDeletions } from '@/lib/youtube-data/sweep'
import type { SocialAccount } from '@/types/database'

const adminMock = jest.requireMock('@/lib/firebase-admin') as {
  getAdminDb: () => MemoryFirestore
  files: Set<string>
  storage: { down: boolean }
}
const db = adminMock.getAdminDb()
const { files, storage } = adminMock

const DAY = 24 * 60 * 60 * 1000
const after = (days: number) => Date.now() + days * DAY

/** What Google's token endpoint answers. */
let google: { status: number; body: Record<string, unknown> } | 'down'
const originalFetch = global.fetch
const originalEnv = { ...process.env }

const metrics = { likes: 5, comments: 1, shares: 0, impressions: 100 }

function seedChannel(id: string, over: Record<string, unknown> = {}) {
  db.seed('social_accounts', id, {
    platform: 'youtube', ownerId: 'owner', workspaceId: 'ws', connectedBy: 'owner', accountId: `UC-${id}`,
    accountName: `Name ${id}`, accountHandle: `@${id}`, profileImageUrl: 'https://img/x.jpg', accessToken: 'at', refreshToken: 'rt',
    billingState: 'billable', isActive: true, tokenHealthStatus: 'healthy', followers: 7, ...over,
  })
  files.add(`social-profiles/ws/youtube-UC-${id}.jpg`)
  db.seed('posts', `post-${id}`, {
    workspaceId: 'ws', ownerId: 'owner', accountId: id, platform: 'youtube', status: 'published', content: 'my words',
    platformMetrics: { youtube: metrics },
    platformStatus: { youtube: { status: 'published', postId: `vid-${id}`, publishedUrl: `https://video.example/vid-${id}` } },
    firstCommentStatus: { state: 'posted', commentId: `c-${id}` },
    platformMetadata: { [id]: { playlist: 'PL1', title: 'my title' } },
  })
  // A video approved on the YouTube page, with its private copy.
  db.seed('youtube_uploads', `up-${id}`, {
    workspaceId: 'ws', ownerId: 'owner', accountId: id, status: 'published', fileId: `file-${id}`, approval: { by: 'owner', byName: 'Marta' },
    platformStatus: { youtube: { status: 'success', postId: `vid-${id}`, publishedUrl: `https://video.example/vid-${id}` } },
  })
  db.seed('youtube_queue_state', `file-${id}`, { workspaceId: 'ws', upload: { id: `up-${id}`, accountId: id } })
  files.add(`youtube-uploads/ws/up-${id}/video.mp4`)
  db.seed('post_metric_snapshots', `snap-${id}`, { platform: 'youtube', accountId: id, workspaceId: 'ws', postId: `post-${id}`, likes: 5 })
  // An older row, from before snapshots named the account.
  db.seed('post_metric_snapshots', `old-snap-${id}`, { platform: 'youtube', workspaceId: 'ws', postId: `post-${id}`, likes: 4 })
  db.seed('account_recent_posts', id, { posts: [{ id: `vid-${id}` }] })
  db.seed('account_metric_snapshots', `${id}_1`, { accountId: id, followers: 7 })
  db.seed('youtube_consents', `publish-${id}`, { kind: 'publish', workspaceId: 'ws', userId: 'owner', postId: `post-${id}` })
  db.seed('youtube_consents', `reply-${id}`, {
    kind: 'reply', workspaceId: 'ws', userId: 'owner', postId: `post-${id}`, platformPostId: `vid-${id}`, commentId: 'c', replyId: 'r', text: 'thanks',
  })
}

function seed() {
  db.seed('workspaces', 'ws', { ownerId: 'owner', isActive: true, name: 'One' })
  db.seed('workspaces', 'ws-other', { ownerId: 'owner', isActive: true, name: 'Two' })
  db.seed('workspaces/ws/daily_metrics', '2026-01-01', {
    platforms: { youtube: metrics, linkedin: { likes: 2, comments: 0, shares: 0, impressions: 10 } },
    basis: { youtube: 'views', linkedin: 'impressions' }, bases: ['impressions', 'views'], mixedBases: true,
    degraded: {}, rebased: {}, totals: { likes: 7, comments: 1, shares: 0, impressions: null, posts: 2 },
  })
  seedChannel('yt')
  db.seed('social_accounts', 'li', { platform: 'linkedin', ownerId: 'owner', workspaceId: 'ws', accountId: 'li-1', accessToken: 'li-at', billingState: 'billable', isActive: true })
  db.seed('posts', 'post-li', { workspaceId: 'ws', ownerId: 'owner', accountId: 'li', platform: 'linkedin', status: 'published', platformMetrics: { linkedin: { likes: 2 } }, platformStatus: { linkedin: { postId: 'urn' } } })
  db.seed('post_metric_snapshots', 'snap-li', { platform: 'linkedin', accountId: 'li', workspaceId: 'ws', postId: 'post-li', likes: 2 })
}

const account = (id = 'yt') => db.read('social_accounts', id)!
const everything = () => JSON.stringify([...db.data.entries()].map(([name, docs]) => [name, [...docs.entries()]]))
const reportedScopes = () => (reportServerError as jest.Mock).mock.calls.map(([, scope]) => scope)

/** Nothing YouTube's API answered is left for the channel; the user's own writing is. */
function expectChannelGone(id = 'yt') {
  const stored = everything()
  for (const trace of [`UC-${id}`, `Name ${id}`, `@${id}`, `vid-${id}`, `c-${id}`]) expect(stored).not.toContain(trace)
  expect(db.read('youtube_uploads', `up-${id}`)).toBeUndefined()
  expect(files.has(`youtube-uploads/ws/up-${id}/video.mp4`)).toBe(false)
  expect(db.read('post_metric_snapshots', `snap-${id}`)).toBeUndefined()
  expect(db.read('post_metric_snapshots', `old-snap-${id}`)).toBeUndefined()
  expect(db.read('account_metric_snapshots', `${id}_1`)).toBeUndefined()
  expect([...files].filter((f) => f.includes(`UC-${id}`))).toEqual([])
  const channel = db.read('social_accounts', id)
  if (channel) {
    expect(channel).not.toHaveProperty('accessToken')
    expect(channel).not.toHaveProperty('refreshToken')
    expect(channel).not.toHaveProperty('followers')
    expect(channel.youtubeDataDeletedAt).toBeDefined()
    expect(channel.youtubeDataDeleteAfter).toBeUndefined()
  }
}

const callDisconnect = (id = 'yt') => disconnect(new NextRequest('https://antwork.io/x', { method: 'POST' }), { params: Promise.resolve({ accountId: id }) })
const callDeleteAccount = () => deleteAccount({ json: async () => ({}) } as never)
const callProcess = () =>
  processRequest(new NextRequest('https://antwork.io/x', { method: 'POST', headers: { 'x-admin-token': 'admin' } }), {
    params: Promise.resolve({ confirmationCode: 'code' }),
  })

beforeEach(() => {
  db.data.clear()
  files.clear()
  storage.down = false
  jest.clearAllMocks()
  google = { status: 400, body: { error: 'invalid_grant' } }
  global.fetch = jest.fn(async () => {
    if (google === 'down') throw new Error('network')
    return new Response(JSON.stringify(google.body), { status: google.status })
  }) as never
  process.env.YOUTUBE_CLIENT_ID = 'id'
  process.env.YOUTUBE_CLIENT_SECRET = 'secret'
  process.env.ADMIN_API_TOKEN = 'admin'
  process.env.APP_URL = 'https://antwork.io'
  delete process.env.STRIPE_SECRET_KEY
  jest.spyOn(console, 'error').mockImplementation(() => undefined)
  jest.spyOn(console, 'warn').mockImplementation(() => undefined)
  jest.spyOn(console, 'log').mockImplementation(() => undefined)
  seed()
})

afterEach(() => {
  jest.restoreAllMocks()
  global.fetch = originalFetch
  process.env = { ...originalEnv }
})

describe('disconnecting a channel', () => {
  it('deletes the tokens at once and the rest with the sweep, leaving posts and other networks', async () => {
    expect((await callDisconnect()).status).toBe(200)
    expect(everything()).not.toContain('"rt"')
    expect((account().youtubeDataDeleteBy as Timestamp).toMillis()).toBeLessThanOrEqual(after(7))

    await sweepYouTubeDeletions(after(2))
    expect(account().accountId).toBe('UC-yt')

    await sweepYouTubeDeletions(after(3.1))
    expectChannelGone()
    expect(db.read('posts', 'post-yt')).toMatchObject({
      content: 'my words',
      platformStatus: { youtube: { status: 'published' } },
      platformMetadata: { yt: { title: 'my title' } },
    })
    expect(db.read('youtube_consents', 'reply-yt')).toMatchObject({ text: 'thanks', platformPostId: null, commentId: null, replyId: null })
    expect(db.read('social_accounts', 'li')).toMatchObject({ accessToken: 'li-at' })
    expect(db.read('post_metric_snapshots', 'snap-li')).toBeDefined()
    expect(db.read('workspaces/ws/daily_metrics', '2026-01-01')).toMatchObject({
      platforms: { linkedin: { likes: 2 } }, bases: ['impressions'], mixedBases: false, totals: { likes: 2, impressions: 10, posts: 2 },
    })
  })

  it('keeps everything when the channel is reconnected first', async () => {
    await callDisconnect()
    const ref = db.collection('social_accounts').doc('yt')
    await ref.update({ billingState: 'billable', isActive: true, refreshToken: 'rt2', ...reconnectedYouTubeFields(account()) })
    await sweepYouTubeDeletions(after(8))
    expect(account()).toMatchObject({ accountId: 'UC-yt', refreshToken: 'rt2' })
    expect(db.read('post_metric_snapshots', 'snap-yt')).toBeDefined()
  })

  it('leaves another connected channel of the workspace alone', async () => {
    seedChannel('second')
    await callDisconnect()
    await sweepYouTubeDeletions(after(3.1))
    expectChannelGone()
    expect(account('second')).toMatchObject({ accountId: 'UC-second', refreshToken: 'rt' })
    expect(db.read('post_metric_snapshots', 'snap-second')).toBeDefined()
    expect(db.read('post_metric_snapshots', 'old-snap-second')).toBeDefined()
    expect(db.read('posts', 'post-second')).toMatchObject({ platformStatus: { youtube: { postId: 'vid-second' } } })
    expect(files.has('social-profiles/ws/youtube-UC-second.jpg')).toBe(true)
  })

  it.each(['released', 'abandoned'])('counts an active channel with an old "%s" billing state as connected', async (billingState) => {
    seedChannel('second', { billingState, isActive: true })
    await callDisconnect()
    await sweepYouTubeDeletions(after(3.1))
    expectChannelGone()
    expect(db.read('post_metric_snapshots', 'snap-second')).toBeDefined()
    expect(db.read('posts', 'post-second')).toMatchObject({
      platformMetrics: { youtube: metrics },
      platformStatus: { youtube: { postId: 'vid-second' } },
    })
  })

  it('keeps the daily history of the channel that stays, from its own readings', async () => {
    seedChannel('second')
    const publishedAt = Timestamp.fromDate(new Date('2026-01-01T10:00:00Z'))
    for (const id of ['yt', 'second']) db.seed('posts', `post-${id}`, { ...db.read('posts', `post-${id}`), publishedAt })
    const reading = (id: string, date: string, likes: number, impressions: number, over: Record<string, unknown> = {}) =>
      db.seed('post_metric_snapshots', `post-${id}_youtube_${date}`, {
        platform: 'youtube', workspaceId: 'ws', postId: `post-${id}`, accountId: id, date, likes, comments: 0, impressions, reachBasis: 'views', ...over,
      })
    reading('yt', '2026-01-01', 5, 100)
    reading('second', '2026-01-01', 3, 30)
    // An older reading, from before they named the account.
    reading('second', '2026-01-02', 4, 50, { accountId: undefined })
    reading('yt', '2026-01-03', 9, 300)
    // A day without a reading before it: what the gap earned lands here, once.
    reading('second', '2026-01-04', 10, 90, { degradedFields: ['comments'] })
    const linkedin = { likes: 2, comments: 0, shares: 0, impressions: 10 }
    for (const day of ['01', '02', '03', '04']) {
      db.seed('workspaces/ws/daily_metrics', `2026-01-${day}`, {
        platforms: { youtube: { likes: 99, comments: 9, shares: 0, impressions: 999 }, linkedin },
        basis: { youtube: 'views', linkedin: 'impressions' }, bases: ['impressions', 'views'], mixedBases: true,
        degraded: {}, rebased: {}, totals: { likes: 101, comments: 9, shares: 0, impressions: null },
      })
    }

    await callDisconnect()
    await sweepYouTubeDeletions(after(3.1))
    expectChannelGone()
    const day = (d: string) => db.read('workspaces/ws/daily_metrics', `2026-01-${d}`)
    expect(day('01')).toMatchObject({
      platforms: { youtube: { likes: 3, comments: 0, shares: 0, impressions: 30 }, linkedin },
      basis: { youtube: 'views' }, bases: ['impressions', 'views'], mixedBases: true, totals: { likes: 5, comments: 0, impressions: null },
    })
    expect(day('02')).toMatchObject({ platforms: { youtube: { likes: 1, impressions: 20 } }, totals: { likes: 3 } })
    // Only the deleted channel had a reading that day.
    expect(day('03')!.platforms).toEqual({ linkedin })
    expect(day('03')).toMatchObject({ bases: ['impressions'], mixedBases: false, totals: { likes: 2, impressions: 10 } })
    expect(day('04')).toMatchObject({ platforms: { youtube: { likes: 6, impressions: 40 } }, degraded: { youtube: ['comments'] } })
  })
})

describe('a deletion that fails part way', () => {
  it('is reported, keeps its mark, and finishes on a later run', async () => {
    await callDisconnect()
    storage.down = true
    expect(await sweepYouTubeDeletions(after(3.1))).toMatchObject({ deleted: 0, failed: 1, overdue: 0 })
    expect(reportedScopes()).toEqual(['youtube_deletion.sweep'])
    expect(account().youtubeDataDeleteAfter).toBeDefined()

    storage.down = false
    expect(await sweepYouTubeDeletions(after(3.2))).toMatchObject({ deleted: 1, failed: 0 })
    expectChannelGone()
  })

  it('is reported under its own name once past the limit', async () => {
    await callDisconnect()
    storage.down = true
    expect(await sweepYouTubeDeletions(after(6.1))).toMatchObject({ failed: 1, overdue: 1 })
    expect(reportedScopes()).toEqual(['youtube_deletion.sweep', 'youtube_deletion.overdue'])
  })

  it('does not stop the next channel', async () => {
    seedChannel('second')
    await callDisconnect('yt')
    await callDisconnect('second')
    const realCollection = db.collection.bind(db)
    const spy = jest.spyOn(db, 'collection').mockImplementation((name: string) => {
      const col = realCollection(name)
      if (name !== 'account_metric_snapshots') return col
      return { ...col, where: (f: string, op: string, v: unknown) => { if (v === 'yt') throw new Error('unavailable'); return col.where(f, op, v) } } as never
    })
    expect(await sweepYouTubeDeletions(after(3.1))).toMatchObject({ deleted: 1, failed: 1 })
    spy.mockRestore()
    expect(account('second').youtubeDataDeletedAt).toBeDefined()
    expect(account('yt').youtubeDataDeleteAfter).toBeDefined()
  })
})

describe('deleting a workspace', () => {
  it('drops the tokens in the same write and deletes the rest with the sweep', async () => {
    const res = await deleteWorkspace({} as never, { params: Promise.resolve({ workspaceId: 'ws' }) })
    expect(res.status).toBe(200)
    expect(db.read('workspaces', 'ws')).toMatchObject({ isActive: false })
    expect(everything()).not.toContain('"rt"')
    expect(account().billingState).toBe('released')
    await sweepYouTubeDeletions(after(3.1))
    expectChannelGone()
  })
})

describe('access revoked at Google', () => {
  const refresh = () => refreshYouTubeToken({ id: 'yt', ...account() } as unknown as SocialAccount)

  it('is marked by the refresh Google refuses, and deleted once Google says so again', async () => {
    await expect(refresh()).rejects.toThrow('invalid_grant')
    expect(account()).toMatchObject({ youtubeDataDeleteReason: 'revoked', accountId: 'UC-yt' })
    await sweepYouTubeDeletions(after(3.1))
    expectChannelGone()
    // Still a connection of the workspace, asking to be reconnected.
    expect(account()).toMatchObject({ billingState: 'billable', tokenHealthStatus: 'needs_reconnection' })
    expect(isReconnectTarget({ accountId: '', accountHandle: '' }, { id: 'UC-yt' })).toBe(true)
  })

  it.each(['invalid_client', 'unauthorized_client'])('is not what %s means: that is our own configuration', async (error) => {
    google = { status: 401, body: { error } }
    await expect(refresh()).rejects.toThrow(error)
    expect(account().youtubeDataDeleteAfter).toBeUndefined()
  })

  it('is called off when Google honours the access after all', async () => {
    await expect(refresh()).rejects.toThrow()
    google = { status: 200, body: { access_token: 'new' } }
    expect(await sweepYouTubeDeletions(after(3.1))).toMatchObject({ kept: 1, deleted: 0 })
    expect(account()).toMatchObject({ accountId: 'UC-yt', refreshToken: 'rt' })
    expect(account().youtubeDataDeleteAfter).toBeUndefined()
  })

  it('waits while Google does not answer, but not past the limit', async () => {
    await expect(refresh()).rejects.toThrow()
    google = 'down'
    expect(await sweepYouTubeDeletions(after(3.1))).toMatchObject({ waiting: 1, deleted: 0 })
    expect(account().accountId).toBe('UC-yt')
    expect(await sweepYouTubeDeletions(after(6.1))).toMatchObject({ deleted: 1 })
    expectChannelGone()
  })

  it('is found daily on the channels no refresh reaches', async () => {
    db.seed('social_accounts', 'yt', { ...account(), isActive: false, billingState: 'paused' })
    seedChannel('healthy')
    seedChannel('demo', { isActive: false, seedTag: 'reviewer' })
    expect(await stampRevokedChannels()).toBe(1)
    expect(account().youtubeDataDeleteReason).toBe('revoked')
    expect(account('healthy').youtubeDataDeleteAfter).toBeUndefined()
    expect(account('demo').youtubeDataDeleteAfter).toBeUndefined()

    google = { status: 200, body: { access_token: 'new' } }
    db.seed('social_accounts', 'healthy', { ...account('healthy'), isActive: false, billingState: 'paused' })
    expect(await stampRevokedChannels()).toBe(0)
    // Asking did not wake the paused channel.
    expect(account('healthy')).toMatchObject({ isActive: false, accessToken: 'at' })
  })
})

describe('a data deletion request', () => {
  const verify = () => {
    const body = new FormData()
    body.set('token', 'tok')
    return confirmRequest(new NextRequest('https://antwork.io/api/data-deletion-request/verify', { method: 'POST', body }))
  }
  beforeEach(() => {
    db.seed('dataDeletionVerifications', 'tok', { email: 'a@example.com', userId: 'owner', verified: false })
  })

  it('deletes the YouTube data without waiting for the review, and disconnects the channel', async () => {
    await verify()
    const [request] = [...db.data.get('dataDeletionRequests')!.values()]
    expect(request.status).toBe('pending')
    expect(account().youtubeDataDeleteReason).toBe('deletion_request')
    await sweepYouTubeDeletions(after(3.1))
    expect(account()).toMatchObject({ billingState: 'released', isActive: false, accountId: '' })
    // The request that stays on record does not name the channel either.
    expectChannelGone()
    expect(JSON.stringify((sendAdminNotice as jest.Mock).mock.calls)).not.toContain('UC-yt')
  })

  it.each([
    ['a usable link', {}],
    ['an expired link', { expiresAt: Timestamp.fromMillis(0) }],
  ])('changes nothing when %s is only opened', async (_name, over) => {
    db.seed('dataDeletionVerifications', 'tok', { ...db.read('dataDeletionVerifications', 'tok'), ...over })
    const before = everything()
    const res = await openLink(new NextRequest('https://antwork.io/api/data-deletion-request/verify?token=tok'))
    expect(res.headers.get('location')).toBe('https://antwork.io/data-deletion-confirm?token=tok')
    expect(everything()).toBe(before)
    expect(sendAdminNotice).not.toHaveBeenCalled()
  })

  it('answers the button with a GET to the status page, and works once', async () => {
    const res = await verify()
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toContain('/data-deletion-status?id=')
    const again = await verify()
    expect(again.status).toBe(303)
    expect(again.headers.get('location')).toBe('https://antwork.io/data-deletion-request?error=already_verified')
    expect(sendAdminNotice).toHaveBeenCalledTimes(1)
  })

  it('tells the admin when it marks channels for a request that was already pending', async () => {
    db.seed('dataDeletionRequests', 'code', { status: 'pending', userId: 'owner', email: 'a@example.com', confirmationCode: 'code', requestedAt: new Date() })
    expect((await verify()).headers.get('location')).toBe('https://antwork.io/data-deletion-status?id=code')
    expect(account().youtubeDataDeleteReason).toBe('deletion_request')
    expect(db.data.get('dataDeletionRequests')!.size).toBe(1)
    expect(sendAdminNotice).toHaveBeenCalledTimes(1)
    expect(sendAdminNotice).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'data_deletion_requested', body: expect.stringContaining('youtubeDataDeleteAfter') }),
    )
  })

  it('is not called off by a reconnect', async () => {
    await verify()
    await db.collection('social_accounts').doc('yt').update(reconnectedYouTubeFields(account()))
    google = { status: 200, body: { access_token: 'new' } }
    expect(await sweepYouTubeDeletions(after(3.1))).toMatchObject({ deleted: 1 })
  })

  it('processed by hand: YouTube data goes first, and a failure leaves the request to be processed again', async () => {
    db.seed('dataDeletionRequests', 'code', { status: 'pending', userId: 'owner', email: 'a@example.com' })
    storage.down = true
    expect((await callProcess()).status).toBe(500)
    expect(db.read('dataDeletionRequests', 'code')).toMatchObject({ status: 'pending' })
    expect(db.read('social_accounts', 'li')).toBeDefined()
    expect(reportedScopes()).toContain('youtube_deletion.erase')

    storage.down = false
    expect((await callProcess()).status).toBe(200)
    expect(db.read('dataDeletionRequests', 'code')).toMatchObject({ status: 'completed' })
    expect(db.read('social_accounts', 'yt')).toBeUndefined()
    expectChannelGone()
  })
})

describe('deleting the account', () => {
  it('deletes the YouTube data and the consent records at once', async () => {
    db.seed('oauth_sessions', 'picker', { userId: 'owner', platform: 'youtube', accessToken: 'picker-token' })
    expect((await callDeleteAccount()).status).toBe(200)
    expectChannelGone()
    expect(db.read('social_accounts', 'yt')).toBeUndefined()
    expect(db.data.get('youtube_consents')!.size).toBe(0)
    expect(db.data.get('oauth_sessions')!.size).toBe(0)
  })

  it('stops when the YouTube data could not go, and the sweep finishes it on its next run', async () => {
    storage.down = true
    expect((await callDeleteAccount()).status).toBe(500)
    expect(hardDeleteWorkspace).not.toHaveBeenCalled()
    expect(reportedScopes()).toContain('youtube_deletion.erase')
    expect(account().youtubeDataDeleteReason).toBe('account_deleted')

    storage.down = false
    expect(await sweepYouTubeDeletions(Date.now() + 1000)).toMatchObject({ deleted: 1 })
    expectChannelGone()
  })
})
