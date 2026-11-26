/**
 * `publishVerdict`: what would stop a send of a saved draft now, from the
 * functions the send runs (`dispatchRefusal`, `pinterestBoardBlocker`,
 * `tiktokConfigProblems` against creator info, `dailyCapOutlook`). Codes and
 * figures only, and every part fails open.
 */

const dailyCapOutlook = jest.fn()
const pinterestBoardBlocker = jest.fn()
const loadTikTokCreatorInfo = jest.fn()
const getMediaDurationsByUrl = jest.fn()
const accountGet = jest.fn()

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({ collection: () => ({ doc: () => ({ get: accountGet }) }) }),
}))
jest.mock('@/lib/posts/daily-cap', () => ({ dailyCapOutlook: (...a: unknown[]) => dailyCapOutlook(...a) }))
jest.mock('@/lib/posts/pinterest-board-gate', () => ({
  PINTEREST_BOARD_REQUIRED: 'pinterest_board_required',
  pinterestBoardBlocker: (...a: unknown[]) => pinterestBoardBlocker(...a),
}))
jest.mock('@/lib/platforms/tiktok/creator-info-server', () => ({
  loadTikTokCreatorInfo: (...a: unknown[]) => loadTikTokCreatorInfo(...a),
}))
jest.mock('@/lib/media/media-durations', () => ({
  getMediaDurationsByUrl: (...a: unknown[]) => getMediaDurationsByUrl(...a),
}))
// The library's type lookups for extension-less URLs; every URL here has one.
jest.mock('@/lib/media/media-types', () => {
  const actual = jest.requireActual('@/lib/media/media-types')
  return { ...actual, getMediaTypesByUrl: jest.fn(async () => new Map()) }
})

import { clearCreatorInfoCache, publishVerdict } from '@/lib/posts/publish-verdict'

const VIDEO = 'https://firebasestorage.googleapis.com/v0/b/bkt/o/workspaces%2Fws-1%2Fmedia%2Fclip.mp4?alt=media'
const CAP = { limit: 15, windowHours: 24, tier: 'free', publishedLast24h: 3, scheduledNext24h: 0, remaining: 12, leftNext24h: 12 }
const CREATOR = {
  privacyLevelOptions: ['PUBLIC_TO_EVERYONE', 'SELF_ONLY'],
  commentDisabled: false,
  duetDisabled: false,
  stitchDisabled: false,
  maxVideoPostDurationSec: 60,
  nickname: 'shop',
  avatarUrl: null,
}

const verdictFor = (post: Record<string, unknown>) =>
  publishVerdict({ postId: 'p1', workspaceId: 'ws-1', ownerId: 'owner-1', post })

beforeEach(() => {
  jest.clearAllMocks()
  clearCreatorInfoCache()
  dailyCapOutlook.mockResolvedValue(CAP)
  pinterestBoardBlocker.mockResolvedValue(null)
  getMediaDurationsByUrl.mockResolvedValue(new Map())
  accountGet.mockResolvedValue({ exists: true, data: () => ({ platform: 'tiktok' }) })
  loadTikTokCreatorInfo.mockResolvedValue(CREATOR)
  jest.spyOn(console, 'warn').mockImplementation(() => {})
})

describe('publishVerdict', () => {
  it('judges nothing for a draft bound to no account', async () => {
    expect(await verdictFor({ content: { text: '', mediaUrls: [] } })).toBeNull()
    expect(dailyCapOutlook).not.toHaveBeenCalled()
  })

  it('reports empty text the way the dispatch guard refuses it, with the daily cap beside it', async () => {
    const verdict = await verdictFor({ accountId: 'acc-li', platform: 'linkedin', content: { text: '  ', mediaUrls: [] } })
    expect(verdict).toEqual({ blockers: [{ code: 'text_required' }], dailyCap: CAP, tiktokVideoChecked: false })
    // The billing owner's tier, the account the post is bound to.
    expect(dailyCapOutlook).toHaveBeenCalledWith({ id: 'acc-li', platform: 'linkedin', workspaceId: 'ws-1' }, 'owner-1')
  })

  it('a ready post has no blockers', async () => {
    const verdict = await verdictFor({ accountId: 'acc-li', platform: 'linkedin', content: { text: 'Hello', mediaUrls: [] } })
    expect(verdict?.blockers).toEqual([])
  })

  it('keeps the figures of a refusal, not its words', async () => {
    const verdict = await verdictFor({ accountId: 'acc-x', platform: 'x', content: { text: 'a'.repeat(300), mediaUrls: [] } })
    expect(verdict?.blockers).toEqual([
      expect.objectContaining({ code: 'over_character_limit', characterCount: 300, characterLimit: 280 }),
    ])
    expect(verdict?.blockers[0]).not.toHaveProperty('message')
  })

  it('a Pinterest account with no boards is refused; the composer picks a board otherwise', async () => {
    pinterestBoardBlocker.mockResolvedValueOnce('no boards')
    const post = { accountId: 'acc-pin', platform: 'pinterest', content: { text: 'Pin', mediaUrls: ['https://s/a.png'] } }
    expect((await verdictFor(post))?.blockers).toEqual([{ code: 'pinterest_board_required' }])
    expect(pinterestBoardBlocker).toHaveBeenCalledWith('acc-pin', undefined)
    expect((await verdictFor(post))?.blockers).toEqual([])
  })

  it("TikTok paid partnership as Only me is refused without asking TikTok", async () => {
    const verdict = await verdictFor({
      accountId: 'acc-tt',
      platform: 'tiktok',
      content: { text: '', mediaUrls: [VIDEO] },
      platformMetadata: { 'acc-tt': { privacyLevel: 'SELF_ONLY', brandedContent: true } },
    })
    expect(verdict?.blockers).toEqual([{ code: 'tiktok_branded_not_private' }])
    expect(verdict?.tiktokVideoChecked).toBe(false)
    expect(loadTikTokCreatorInfo).not.toHaveBeenCalled()
  })

  it("a TikTok video over this creator's cap, with both lengths; creator info is cached", async () => {
    getMediaDurationsByUrl.mockResolvedValue(new Map([[VIDEO, 95]]))
    const post = {
      accountId: 'acc-tt',
      platform: 'tiktok',
      content: { text: 'clip', mediaUrls: [VIDEO] },
      platformMetadata: { 'acc-tt': { privacyLevel: 'PUBLIC_TO_EVERYONE' } },
    }
    const verdict = await verdictFor(post)
    expect(verdict?.blockers).toEqual([{ code: 'tiktok_video_too_long', durationSeconds: 95, maxDurationSeconds: 60 }])
    expect(verdict?.tiktokVideoChecked).toBe(true)
    await verdictFor(post)
    expect(loadTikTokCreatorInfo).toHaveBeenCalledTimes(1)
  })

  it('TikTok not answering leaves the cap unchecked, not blocked', async () => {
    getMediaDurationsByUrl.mockResolvedValue(new Map([[VIDEO, 95]]))
    loadTikTokCreatorInfo.mockRejectedValueOnce(new Error('rate limited'))
    const verdict = await verdictFor({
      accountId: 'acc-tt',
      platform: 'tiktok',
      content: { text: 'clip', mediaUrls: [VIDEO] },
      platformMetadata: { 'acc-tt': { privacyLevel: 'PUBLIC_TO_EVERYONE' } },
    })
    expect(verdict).toEqual({ blockers: [], dailyCap: CAP, tiktokVideoChecked: false })
  })

  it('a failing daily-cap read is unknown, not a block', async () => {
    dailyCapOutlook.mockRejectedValueOnce(new Error('UNAVAILABLE'))
    const verdict = await verdictFor({ accountId: 'acc-li', platform: 'linkedin', content: { text: 'Hello', mediaUrls: [] } })
    expect(verdict).toEqual({ blockers: [], dailyCap: null, tiktokVideoChecked: false })
  })

  it("names a YouTube playlist and captions the upload will go out without, as a notice, not a blocker (#3460)", async () => {
    const post = {
      accountId: 'acc-yt',
      platform: 'youtube',
      content: { text: 'Episode 3', mediaUrls: [] },
      platformMetadata: { 'acc-yt': { playlist: 'Series', captions: [{ language: 'en', srt: '1\n00:00:00,000 --> 00:00:01,000\nHi\n' }] } },
    }
    const verdict = await verdictFor(post)
    expect(verdict?.youtubeExtrasSkipped).toEqual(['playlist', 'captions'])
    expect(verdict?.blockers.map((b) => b.code)).not.toContain('youtube_extras')
    expect((await verdictFor({ ...post, platformMetadata: { 'acc-yt': { title: 'T' } } }))?.youtubeExtrasSkipped).toBeUndefined()
  })
})
