/**
 * Changing a published post's text on the platform (`editPublishedPost`).
 *
 * The platform is changed first and Antwork's copy only after it said yes; a
 * platform with no edit (X, Instagram, Threads, TikTok, Bluesky) is
 * refused before anything is called. No real platform is called: each
 * editor is mocked.
 */

import { editPublishedPost } from '@/lib/posts/edit-published-post'
import { canEditLive, LIVE_EDIT_PLATFORMS } from '@/lib/posts/live-edit-platforms'
import { liveEditRefusalAnswer } from '@/lib/posts/live-edit-refusals'
import { editOnLinkedIn } from '@/lib/platforms/linkedin/editor'
import { editOnTelegram } from '@/lib/platforms/telegram/editor'
import { editOnPinterest } from '@/lib/platforms/pinterest/editor'
import { captureServer } from '@/lib/server-analytics'
import { editPublishedYouTube } from '@/lib/posts/edit-published-youtube'

let workspaceDoc: Record<string, unknown>
let accountDoc: Record<string, unknown> | null
const postUpdate = jest.fn()

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: jest.fn(() => ({
    collection: jest.fn((name: string) => ({
      doc: jest.fn((id: string) => {
        if (name === 'posts') return { update: postUpdate, get: async () => ({ exists: false }) }
        if (name === 'social_accounts') return { get: async () => ({ exists: accountDoc !== null, id, data: () => accountDoc }) }
        return { get: async () => ({ exists: true, data: () => workspaceDoc }) }
      }),
    })),
  })),
}))
jest.mock('firebase-admin/firestore', () => ({ Timestamp: { now: () => ({ toDate: () => new Date('2026-11-07T10:00:00Z') }) }, FieldPath: class {} }))
jest.mock('@/lib/workspace-access', () => ({ isWorkspaceMember: jest.fn(async () => true) }))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))
jest.mock('@/lib/platforms/linkedin/editor', () => ({ editOnLinkedIn: jest.fn(async () => undefined) }))
jest.mock('@/lib/platforms/facebook/editor', () => ({ editOnFacebook: jest.fn(async () => undefined) }))
jest.mock('@/lib/platforms/mastodon/editor', () => ({ editOnMastodon: jest.fn(async () => undefined) }))
jest.mock('@/lib/platforms/telegram/editor', () => ({ editOnTelegram: jest.fn(async () => undefined) }))
jest.mock('@/lib/platforms/discord/editor', () => ({ editOnDiscord: jest.fn(async () => undefined) }))
jest.mock('@/lib/platforms/google-business/editor', () => ({ editOnGoogleBusiness: jest.fn(async () => undefined) }))
jest.mock('@/lib/platforms/pinterest/editor', () => ({ editOnPinterest: jest.fn(async () => undefined) }))
jest.mock('@/lib/platforms/slack/editor', () => ({ editOnSlack: jest.fn(async () => undefined) }))
jest.mock('@/lib/posts/edit-published-youtube', () => ({
  editPublishedYouTube: jest.fn(async () => ({ ok: true, editedAt: '2026-11-11T10:00:00.000Z', result: { changed: ['title'] } })),
}))

const published = (platform: string, extra: Record<string, unknown> = {}) => ({
  workspaceId: 'ws1',
  accountId: 'acc1',
  platform,
  status: 'published',
  content: { text: 'old text', mediaUrls: [] },
  platformStatus: { [platform]: { status: 'success', postId: 'urn:li:share:1', publishedUrl: 'https://live/1' } },
  ...extra,
})

const edit = (post: Record<string, unknown>, text = 'new text', actorId = 'owner1') =>
  editPublishedPost({ postId: 'p1', actorId, workspaceId: 'ws1', post, text, surface: 'mcp' })

describe('editPublishedPost', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    workspaceDoc = { ownerId: 'owner1', settings: {} }
    accountDoc = { workspaceId: 'ws1', platform: 'linkedin', accessToken: 't' }
  })

  it('changes the live LinkedIn post, then the copy, and counts it', async () => {
    const outcome = await edit(published('linkedin'))

    expect(outcome).toEqual(expect.objectContaining({ ok: true, platform: 'linkedin', publishedUrl: 'https://live/1' }))
    expect(editOnLinkedIn).toHaveBeenCalledWith(expect.objectContaining({ id: 'acc1' }), 'urn:li:share:1', 'new text', undefined)
    expect(postUpdate).toHaveBeenCalledWith(expect.objectContaining({ 'content.text': 'new text', editedBy: 'owner1' }))
    expect(captureServer).toHaveBeenCalledWith('owner1', 'post_edited_live', expect.objectContaining({ platform: 'linkedin' }), undefined, { surface: 'mcp' })
  })

  it.each(['x', 'instagram', 'threads', 'tiktok', 'bluesky'])('refuses %s before calling anything', async (platform) => {
    const outcome = await edit(published(platform))

    expect(outcome).toEqual({ ok: false, refusal: { kind: 'unsupported', platform } })
    expect(postUpdate).not.toHaveBeenCalled()
    expect(liveEditRefusalAnswer({ kind: 'unsupported', platform }).code).toBe('edit_not_supported_on_platform')
  })

  it('keeps the copy unchanged when the platform refuses', async () => {
    ;(editOnLinkedIn as jest.Mock).mockRejectedValueOnce(new Error('LinkedIn edit failed (403): ACCESS_DENIED'))

    const outcome = await edit(published('linkedin'))

    expect(outcome).toEqual({ ok: false, refusal: { kind: 'platform_error', platform: 'linkedin', message: 'LinkedIn edit failed (403): ACCESS_DENIED' } })
    expect(postUpdate).not.toHaveBeenCalled()
  })

  it("answers Pinterest's app-access refusal in plain words, never asking for a reconnect (#3231)", async () => {
    ;(editOnPinterest as jest.Mock).mockRejectedValueOnce(
      new Error(`Pinterest refused Antwork's app access to this account (401): {"code":3,"message":"Your application does not have access to this restricted feature."}`),
    )

    const outcome = await edit(published('pinterest'))

    expect(outcome).toEqual({ ok: false, refusal: { kind: 'app_access_refused', platform: 'pinterest' } })
    expect(postUpdate).not.toHaveBeenCalled()
    const answer = liveEditRefusalAnswer({ kind: 'app_access_refused', platform: 'pinterest' })
    expect(answer).toEqual(expect.objectContaining({ status: 409, code: 'app_access_refused' }))
    expect(answer.message).toContain("Pinterest refused Antwork's app access")
    expect(answer.message).toContain('reconnecting will not help')
    expect(answer.message).not.toMatch(/\{|code 3|please reconnect|reconnect (it|your|pinterest)/i)
  })

  it('refuses text over the platform limit', async () => {
    const outcome = await edit(published('linkedin'), 'x'.repeat(3001))

    expect(outcome.ok).toBe(false)
    expect(!outcome.ok && outcome.refusal.kind).toBe('invalid_text')
    expect(editOnLinkedIn).not.toHaveBeenCalled()
  })

  it('refuses a post that is not live', async () => {
    const outcome = await edit({ ...published('linkedin'), status: 'scheduled', platformStatus: {} })

    expect(outcome).toEqual({ ok: false, refusal: { kind: 'not_published' } })
  })

  it('refuses a member when the workspace requires approval, not its owner', async () => {
    workspaceDoc = { ownerId: 'owner1', settings: { requireApproval: true } }

    expect(await edit(published('linkedin'), 'new text', 'member1')).toEqual({ ok: false, refusal: { kind: 'approval_required' } })
    expect((await edit(published('linkedin'), 'new text', 'owner1')).ok).toBe(true)
  })

  it('refuses when the account is no longer in the workspace', async () => {
    accountDoc = { workspaceId: 'other' }

    expect(await edit(published('linkedin'))).toEqual({ ok: false, refusal: { kind: 'account_unavailable', platform: 'linkedin' } })
  })

  it('edits a Telegram caption when the post had media', async () => {
    accountDoc = { workspaceId: 'ws1', platform: 'telegram', accountId: '-100' }
    const post = published('telegram', {
      content: { text: 'old', mediaUrls: ['https://m/1.jpg'] },
      platformStatus: { telegram: { status: 'success', postId: '11,12' } },
    })

    await edit(post, 'caption')

    expect(editOnTelegram).toHaveBeenCalledWith(expect.anything(), '11,12', 'caption', true)
  })

  it('hands a YouTube video to the YouTube writer with the owner and the video id', async () => {
    accountDoc = { workspaceId: 'ws1', platform: 'youtube', ownerId: 'owner1' }
    const post = published('youtube', { platformStatus: { youtube: { status: 'success', postId: 'vid1' } } })

    const outcome = await editPublishedPost({ postId: 'p1', actorId: 'owner1', workspaceId: 'ws1', post, youtube: { title: 'New' }, surface: 'mcp' })

    expect(outcome).toEqual(expect.objectContaining({ ok: true, platform: 'youtube', youtube: { changed: ['title'] } }))
    expect(editPublishedYouTube).toHaveBeenCalledWith(expect.objectContaining({ videoId: 'vid1', ownerId: 'owner1', change: { title: 'New' } }))
    expect(captureServer).toHaveBeenCalledWith('owner1', 'post_edited_live', expect.objectContaining({ platform: 'youtube', youtube_changes: ['title'] }), undefined, { surface: 'mcp' })
  })

  it('names the editable platforms, X and Instagram not among them', () => {
    expect(LIVE_EDIT_PLATFORMS).toEqual(expect.arrayContaining(['linkedin', 'facebook', 'mastodon']))
    expect(canEditLive('x')).toBe(false)
    expect(canEditLive('instagram')).toBe(false)
    expect(canEditLive('linkedin')).toBe(true)
  })
})
