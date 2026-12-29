/**
 * Approve in Antwork (`approveYouTubePosts`), and the REST API refusing YouTube.
 *
 * The send itself is mocked: these tests are about who may approve, that the
 * tap is passed on as the owner's consent with source `app`, which send each
 * post replays (its time, or now), and that a refused post stays as it was
 * while the rest go.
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
jest.mock('@/lib/workspace-access', () => ({ canInWorkspace: jest.fn(async () => true) }))
jest.mock('@/lib/posts/publish-post', () => ({ publishPostById: jest.fn(), scheduleStoredPost: jest.fn() }))
jest.mock('@/lib/posts/schedule-horizon', () => ({ isBeyondOwnerHorizon: jest.fn(async () => false) }))
jest.mock('@/lib/media/media-durations', () => ({ getMediaDurationsByUrl: jest.fn(async () => new Map()) }))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))
jest.mock('@/services/cloud-tasks-service', () => ({ CloudTasksService: { cancelScheduledPost: jest.fn() } }))
jest.mock('@/lib/platforms/youtube/consent-notify', () => ({ notifyYouTubeConsentPending: jest.fn(async () => true) }))
jest.mock('@/lib/youtube-uploads/switch', () => ({ youtubePageEnabled: jest.fn(() => false) }))
jest.mock('@/lib/youtube-uploads/approver', () => ({
  reviewWorkspace: jest.fn(async () => ({ ownerId: 'owner-1' })),
  loadChannel: jest.fn(async () => ({ userId: 'connector-1' })),
  mayApprove: jest.fn((uid: string) => uid === 'owner-1' || uid === 'connector-1'),
}))

import { youtubePageEnabled } from '@/lib/youtube-uploads/switch'
import { approveYouTubePosts, youtubeApprovalRows } from '@/lib/platforms/youtube/approve-youtube'
import { publishPostById, scheduleStoredPost } from '@/lib/posts/publish-post'
import { canInWorkspace } from '@/lib/workspace-access'
import { commitRefusal } from '@/lib/api-v1/commit-refusals'
import { PostingGuardRefusal } from '@/lib/posts/posting-guards'
import { youtubeOffApi } from '@/lib/api-v1/youtube-off-api'

const publish = publishPostById as jest.Mock
const schedule = scheduleStoredPost as jest.Mock
const LATER = new Date(Date.now() + 6 * 60 * 60 * 1000)

function yt(extra: Doc = {}): Doc {
  return {
    workspaceId: 'ws-1',
    ownerId: 'owner-1',
    platform: 'youtube',
    accountId: 'yt-1',
    status: 'draft',
    content: { text: 'Bread', mediaUrls: ['https://cdn/a.mp4'] },
    ...extra,
  }
}

beforeEach(() => {
  jest.clearAllMocks()
  ;(youtubePageEnabled as jest.Mock).mockReturnValue(false)
  ;(canInWorkspace as jest.Mock).mockResolvedValue(true)
  publish.mockImplementation(async () => ({ ok: true, platform: 'youtube', at: new Date(), cloudTaskName: 't' }))
  schedule.mockImplementation(async ({ at }: { at: Date }) => ({ ok: true, platform: 'youtube', at, cloudTaskName: 't' }))
  posts = {
    held: yt({ status: 'pending_approval', approval: { state: 'pending', kind: 'youtube_consent', intent: { kind: 'at', at: LATER.toISOString() } } }),
    draft: yt({ scheduledFor: new Date(Date.now() - 60_000) }),
    li: { ...yt(), platform: 'linkedin' },
    live: yt({ status: 'published' }),
  }
})

describe('approveYouTubePosts', () => {
  it('passes the tap on as the owner\'s consent from the app, and sends each post the way it was asked', async () => {
    const results = await approveYouTubePosts('user-1', 'ws-1', ['held', 'draft'])
    expect(results).toEqual([
      expect.objectContaining({ postId: 'held', ok: true, sent: 'scheduled' }),
      expect.objectContaining({ postId: 'draft', ok: true, sent: 'published_now' }),
    ])
    expect(schedule).toHaveBeenCalledWith(
      expect.objectContaining({
        postId: 'held',
        at: LATER,
        surface: 'approval_app',
        youtube: { consent: { source: 'app', userId: 'user-1', batchSize: 2 } },
      }),
    )
    expect(publish).toHaveBeenCalledWith(expect.objectContaining({ postId: 'draft', surface: 'approval_app' }))
    // The YouTube hold is answered: its approval is deleted (the mock keeps Firestore's delete sentinel).
    expect(posts.held.approval).not.toHaveProperty('state')
  })

  it('refuses anyone who may not send posts in the workspace', async () => {
    ;(canInWorkspace as jest.Mock).mockResolvedValue(false)
    expect(await approveYouTubePosts('stranger', 'ws-1', ['held'])).toBeNull()
    expect(await youtubeApprovalRows('stranger', 'ws-1', ['held'])).toBeNull()
    expect(publish).not.toHaveBeenCalled()
  })

  it('skips what is not a waiting YouTube post, and one refused send stops nothing else', async () => {
    publish.mockImplementationOnce(async () => ({ ok: false, refusal: { kind: 'not_bound' } }))
    const results = await approveYouTubePosts('user-1', 'ws-1', ['draft', 'li', 'live', 'gone', 'held'])
    expect(results?.map((r) => [r.postId, r.ok ? 'ok' : (r as { reason: string }).reason])).toEqual([
      ['draft', 'send'],
      ['li', 'not_youtube'],
      ['live', 'not_sendable'],
      ['gone', 'not_found'],
      ['held', 'ok'],
    ])
  })

  it('shows each post\'s summary on the page', async () => {
    const rows = await youtubeApprovalRows('user-1', 'ws-1', ['held'])
    expect(rows?.[0]).toMatchObject({ ok: true, summary: { postId: 'held', title: 'Bread', scheduledFor: LATER.toISOString() } })
  })
})

describe('with the YouTube page on', () => {
  beforeEach(() => (youtubePageEnabled as jest.Mock).mockReturnValue(true))

  it('takes the yes of the owner or of whoever connected the channel, and of no other member', async () => {
    expect(await approveYouTubePosts('member-1', 'ws-1', ['draft'])).toEqual([{ postId: 'draft', ok: false, reason: 'not_allowed' }])
    expect(publish).not.toHaveBeenCalled()
    expect((await approveYouTubePosts('owner-1', 'ws-1', ['draft']))?.[0].ok).toBe(true)
    expect((await approveYouTubePosts('connector-1', 'ws-1', ['held']))?.[0].ok).toBe(true)
  })

  it('approves one video at a time', async () => {
    const results = await approveYouTubePosts('owner-1', 'ws-1', ['held', 'draft'])
    expect(results?.map((r) => r.ok)).toEqual([false, false])
    expect(publish).not.toHaveBeenCalled()
    expect(schedule).not.toHaveBeenCalled()
  })
})

describe('the REST API and YouTube', () => {
  it('answers a YouTube send 403 youtube_not_available_via_api', () => {
    const refused = commitRefusal(new PostingGuardRefusal({ code: 'youtube_not_available_via_api', platform: 'youtube' }))
    expect(refused).toMatchObject({ status: 403, code: 'youtube_not_available_via_api' })
  })

  it('words the refusal in the API envelope', async () => {
    const response = youtubeOffApi()
    expect(response.status).toBe(403)
    const body = await response.json()
    expect(body.error).toMatchObject({ type: 'permission_error', code: 'youtube_not_available_via_api' })
  })

  it('keeps the other guard refusals a 409', () => {
    expect(commitRefusal(new PostingGuardRefusal({ code: 'duplicate_post', platform: 'x' }))?.status).toBe(409)
  })
})
