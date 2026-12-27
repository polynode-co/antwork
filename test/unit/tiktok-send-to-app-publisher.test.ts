/**
 * The publisher's inbox flow (#3573): a post set to `sendToApp` uploads to
 * TikTok's inbox endpoint with the video alone (no caption, no choices, no
 * creator info), and answers `sentToApp` rather than a published video.
 * TikTok's cap on videos waiting in the app is refused with a next step.
 *
 * https://developers.tiktok.com/doc/content-posting-api-reference-upload-video
 */
import type { ScheduledPost, SocialAccount } from '@/types/database'
import { publishToTikTok } from '@/lib/platforms/tiktok/publisher'
import { isTikTokPendingShareHold, PENDING_SHARE_HOLD_MS, TIKTOK_PENDING_SHARE_LIMIT_MESSAGE } from '@/lib/platforms/tiktok/pending-share-hold'
import { fetchTikTokCreatorInfo } from '@/lib/platforms/tiktok/creator-info'
import { rememberTikTokSettings } from '@/lib/platforms/tiktok/last-settings'
import { fetchTikTokPublishStatus } from '@/lib/platforms/tiktok/publish-status'
import { isPreflightRejection, parsePlatformError, PreflightRejectionError } from '@/lib/platforms/common/error-parser'
import { failureKind } from '@/lib/posts/failure-kind'

const file = {
  exists: async () => [true],
  getMetadata: async () => [{ contentType: 'video/mp4', size: 1000 }],
}
const mockAccounts = new Map<string, Record<string, unknown>>()
const mockAccountRead = jest.fn(async (id: string) => ({ data: () => mockAccounts.get(id) }))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({
      doc: (id: string) => ({
        get: () => mockAccountRead(id),
        update: async (patch: Record<string, unknown>) => void mockAccounts.set(id, { ...mockAccounts.get(id), ...patch }),
      }),
    }),
  }),
  getAdminStorage: () => ({ bucket: () => ({ file: () => file }) }),
}))
jest.mock('@/lib/platforms/common/storage-stream', () => ({
  readStoredVideoDurationSeconds: async () => 12,
  readStoredVideoTrackInfo: async () => null,
  storageRangeBody: () => 'bytes',
  streamedInit: (init: unknown) => init,
}))
jest.mock('@/lib/platforms/common/video-picture-check', () => ({ checkVideoPicture: () => null }))
jest.mock('@/lib/media/media-durations', () => ({ getMediaDurationsByUrl: async () => new Map() }))
jest.mock('@/lib/platforms/tiktok/creator-info', () => ({
  ...jest.requireActual('@/lib/platforms/tiktok/creator-info'),
  fetchTikTokCreatorInfo: jest.fn(),
}))
jest.mock('@/lib/platforms/tiktok/last-settings', () => ({ rememberTikTokSettings: jest.fn(async () => undefined) }))
jest.mock('@/lib/platforms/tiktok/publish-status', () => ({ fetchTikTokPublishStatus: jest.fn() }))

const ACCOUNT = { id: 'acc_tt', accountName: 'Antwork', accessToken: 'tok', lastSyncAt: new Date() } as unknown as SocialAccount
const VIDEO = 'https://firebasestorage.googleapis.com/v0/b/b/o/u%2Fclip.mp4?alt=media&token=t'

function post(config: Record<string, unknown>): ScheduledPost {
  return {
    id: 'p1',
    workspaceId: 'ws1',
    accountId: 'acc_tt',
    platform: 'tiktok',
    status: 'scheduled',
    content: { text: 'My caption #tiktok', mediaUrls: [VIDEO] },
    platformMetadata: { acc_tt: config },
  } as unknown as ScheduledPost
}

let fetchMock: jest.Mock

beforeEach(() => {
  jest.clearAllMocks()
  mockAccounts.clear()
  jest.spyOn(console, 'log').mockImplementation(() => {})
  jest.spyOn(console, 'warn').mockImplementation(() => {})
  jest.spyOn(console, 'error').mockImplementation(() => {})
  // The status waits are 5 s each; run them at once.
  jest.spyOn(global, 'setTimeout').mockImplementation(((fn: () => void) => {
    fn()
    return 0
  }) as never)
  fetchMock = jest.fn(async (url: string) => {
    if (url.includes('/init/')) {
      return { ok: true, status: 200, json: async () => ({ data: { upload_url: 'https://upload.test/1', publish_id: 'v_inbox_file~v2.1' } }) }
    }
    return { ok: true, status: 201, text: async () => '' }
  })
  ;(global as unknown as { fetch: unknown }).fetch = fetchMock
  ;(fetchTikTokPublishStatus as jest.Mock).mockResolvedValue({ status: 'SEND_TO_USER_INBOX', videoId: null, failReason: null })
})

afterEach(() => jest.restoreAllMocks())

describe('a post set to finish in the TikTok app', () => {
  it('uploads to the inbox endpoint with the video alone and answers sentToApp', async () => {
    const out = await publishToTikTok(ACCOUNT, post({ sendToApp: true }))
    expect(out).toEqual({ sentToApp: true, publishId: 'v_inbox_file~v2.1' })

    const [initUrl, init] = fetchMock.mock.calls[0]
    expect(initUrl).toBe('https://open.tiktokapis.com/v2/post/publish/inbox/video/init/')
    const body = JSON.parse(init.body)
    expect(Object.keys(body)).toEqual(['source_info'])
    expect(body.source_info).toMatchObject({ source: 'FILE_UPLOAD', video_size: 1000 })

    // No Direct Post choice applies, and none is remembered as the account's usual.
    expect(fetchTikTokCreatorInfo).not.toHaveBeenCalled()
    expect(rememberTikTokSettings).not.toHaveBeenCalled()
    expect(fetchTikTokPublishStatus).toHaveBeenCalledWith(ACCOUNT, 'v_inbox_file~v2.1')
  })

  it('fails like any TikTok upload when TikTok refuses the video', async () => {
    ;(fetchTikTokPublishStatus as jest.Mock).mockResolvedValue({ status: 'FAILED', videoId: null, failReason: 'file_format_check_failed' })
    await expect(publishToTikTok(ACCOUNT, post({ sendToApp: true }))).rejects.toThrow('TikTok upload failed: file_format_check_failed')
  })

  it('still reads as sent when the status read fails: the video is uploaded', async () => {
    ;(fetchTikTokPublishStatus as jest.Mock).mockRejectedValue(new Error('TikTok status/fetch error (500)'))
    await expect(publishToTikTok(ACCOUNT, post({ sendToApp: true }))).resolves.toEqual({ sentToApp: true, publishId: 'v_inbox_file~v2.1' })
  })

  it('refuses TikTok\'s cap on videos waiting in the app with what to do next', async () => {
    fetchMock.mockImplementationOnce(async () => ({
      ok: false,
      status: 403,
      statusText: 'Forbidden',
      text: async () => JSON.stringify({ error: { code: 'spam_risk_too_many_pending_share', message: 'daily upload cap' } }),
    }))
    const error = await publishToTikTok(ACCOUNT, post({ sendToApp: true })).catch((e: unknown) => e)
    expect(isPreflightRejection(error)).toBe(true)
    expect((error as Error).message).toBe(TIKTOK_PENDING_SHARE_LIMIT_MESSAGE)
    expect(TIKTOK_PENDING_SHARE_LIMIT_MESSAGE).toContain('Open the TikTok app')

    // Shown whole as the advice, and a Retry: the post needs no edit, and once
    // the app is cleared the same post goes through.
    const parsed = parsePlatformError(error as Error, 'tiktok')
    expect(parsed.actionableAdvice).toBe(TIKTOK_PENDING_SHARE_LIMIT_MESSAGE)
    expect(failureKind('tiktok', parsed)).toBe('retry')
  })

  it('leaves the publisher\'s other refusals as something to fix in the post', () => {
    const parsed = parsePlatformError(new PreflightRejectionError('TikTok accepts videos up to 4 GB. Use a smaller file.'), 'tiktok')
    expect(failureKind('tiktok', parsed)).toBe('fix')
  })
})

describe('after TikTok refused the account for too many videos waiting', () => {
  const START = Date.now()
  let now = START
  const inits = () => fetchMock.mock.calls.filter(([url]) => String(url).includes('/init/')).length
  const send = (account = ACCOUNT) =>
    publishToTikTok(account, post({ sendToApp: true })).then(() => 'sent', (e: unknown) => e as Error)
  const refuseOnce = () =>
    fetchMock.mockImplementationOnce(async () => ({
      ok: false,
      status: 403,
      statusText: 'Forbidden',
      text: async () => JSON.stringify({ error: { code: 'spam_risk_too_many_pending_share' } }),
    }))

  beforeEach(() => {
    now = START
    jest.spyOn(Date, 'now').mockImplementation(() => now)
  })

  it('the rest of the batch stops without calling TikTok, with the same advice', async () => {
    refuseOnce()
    const refused = await send()
    expect(isTikTokPendingShareHold(refused)).toBe(false)

    for (let i = 0; i < 5; i++) {
      now += 1000
      const held = await send()
      expect(isTikTokPendingShareHold(held)).toBe(true)
      expect(isPreflightRejection(held)).toBe(true)
      expect(failureKind('tiktok', parsePlatformError(held as Error, 'tiktok'))).toBe('retry')
      expect((held as Error).message).toBe(TIKTOK_PENDING_SHARE_LIMIT_MESSAGE)
    }
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('a post held does not lengthen the hold; a minute after the refusal TikTok is asked again', async () => {
    refuseOnce()
    await send()
    now = START + PENDING_SHARE_HOLD_MS - 1
    expect(isTikTokPendingShareHold(await send())).toBe(true)
    // What a Retry pressed right after the refusal meets: it is dispatched a minute later.
    now = START + PENDING_SHARE_HOLD_MS
    expect(await send()).toBe('sent')
    expect(await send()).toBe('sent')
  })

  it('still full a minute later: refused once more, and held again from there', async () => {
    refuseOnce()
    await send()
    now += PENDING_SHARE_HOLD_MS
    refuseOnce()
    expect(isTikTokPendingShareHold(await send())).toBe(false)
    now += 1000
    expect(isTikTokPendingShareHold(await send())).toBe(true)
    expect(inits()).toBe(2)
  })

  it('stops a post that was being prepared when the refusal came', async () => {
    // The account as the route loaded it carries no mark; the stored one does.
    mockAccounts.set('acc_tt', { tiktokPendingShareLimitAt: { toMillis: () => now } })
    expect(isTikTokPendingShareHold(await send())).toBe(true)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('leaves other accounts alone, and an unreadable mark sends the post', async () => {
    refuseOnce()
    await send()
    expect(await send({ ...ACCOUNT, id: 'acc_other' })).toEqual('sent')
    mockAccountRead.mockRejectedValueOnce(new Error('UNAVAILABLE'))
    expect(await send()).toBe('sent')
  })

  it('another refusal does not hold the account', async () => {
    fetchMock.mockImplementationOnce(async () => ({ ok: false, status: 429, statusText: '', text: async () => '{"error":{"code":"rate_limit_exceeded"}}' }))
    expect(String(await send())).toContain('429')
    expect(await send()).toBe('sent')
  })
})

describe('direct posting is unchanged', () => {
  it('posts through Direct Post with the caption and choices, after creator info', async () => {
    ;(fetchTikTokCreatorInfo as jest.Mock).mockResolvedValue({
      privacyLevelOptions: ['PUBLIC_TO_EVERYONE'],
      commentDisabled: false,
      duetDisabled: false,
      stitchDisabled: false,
      maxVideoPostDurationSec: 600,
      nickname: 'n',
      avatarUrl: null,
    })
    fetchMock.mockImplementation(async (url: string) => {
      if (url.includes('/init/')) {
        return { ok: true, status: 200, json: async () => ({ data: { upload_url: 'https://upload.test/1', publish_id: 'v_pub_file~v2.1' } }) }
      }
      if (url.includes('/status/fetch/')) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ data: { status: 'PUBLISH_COMPLETE', publicaly_available_post_id: [] } }) }
      }
      return { ok: true, status: 201, text: async () => '' }
    })
    // The cap on videos waiting in the app is not one on direct posts.
    mockAccounts.set('acc_tt', { tiktokPendingShareLimitAt: { toMillis: () => Date.now() } })
    const out = await publishToTikTok(ACCOUNT, post({ privacyLevel: 'PUBLIC_TO_EVERYONE', allowComments: true }))
    // Public, and TikTok gave no video id yet: processing on TikTok.
    expect(out).toEqual({ postId: 'v_pub_file~v2.1', publishId: 'v_pub_file~v2.1', processing: true })
    const [initUrl, init] = fetchMock.mock.calls[0]
    expect(initUrl).toBe('https://open.tiktokapis.com/v2/post/publish/video/init/')
    expect(JSON.parse(init.body).post_info).toMatchObject({ title: 'My caption #tiktok', privacy_level: 'PUBLIC_TO_EVERYONE', disable_comment: false })
    expect(fetchTikTokPublishStatus).not.toHaveBeenCalled()
    expect(rememberTikTokSettings).toHaveBeenCalled()
  })
})
