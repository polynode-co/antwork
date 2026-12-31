/**
 * A TikTok draft with images (#506): accepted, and asked the settings a photo
 * post has. TikTok has no Duet or Stitch on photos, so neither is asked.
 */
import { assessPost, publishBlockers, type MediaLookups } from '@/lib/posts/post-readiness'
import { draftTikTokChoices, resolveTikTokDispatch } from '@/lib/platforms/tiktok/dispatch-settings'
import { backlogTikTokSettingsFor } from '@/lib/ideas/backlog'
import { tiktokMediaKind } from '@/lib/platforms/tiktok/post-settings'

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({ doc: () => ({ get: async () => ({ exists: true, data: () => ({ platform: 'tiktok' }) }) }) }),
  }),
}))
jest.mock('@/lib/platforms/tiktok/last-settings', () => ({
  TIKTOK_LAST_SETTINGS_FIELD: 'tiktokLastSettings',
  rememberTikTokSettings: jest.fn(async () => undefined),
}))
jest.mock('@/lib/platforms/tiktok/creator-info-server', () => ({
  loadTikTokCreatorInfo: jest.fn(async () => ({
    privacyLevelOptions: ['PUBLIC_TO_EVERYONE', 'SELF_ONLY'],
    commentDisabled: false,
    duetDisabled: false,
    stitchDisabled: false,
    maxVideoPostDurationSec: 600,
    nickname: 'Creator',
    avatarUrl: null,
  })),
}))
jest.mock('@/lib/media/media-durations', () => ({ getMediaDurationsByUrl: jest.fn(async () => new Map()) }))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = Record<string, any>
const pngs = (n: number) => Array.from({ length: n }, (_, i) => `https://x.test/slide-${i + 1}.png`)
const STORED = { privacyLevel: 'PUBLIC_TO_EVERYONE', allowComments: true, allowDuet: true, allowStitch: true }
const lookups: MediaLookups = {
  mediaTypes: async () => new Map([['https://x.test/no-extension', 'image']]),
  mediaDurations: async () => new Map(),
  tiktokLastSettings: async () => STORED,
}
const draft = (mediaUrls: string[]) =>
  assessPost(
    { id: 'p1', platform: 'tiktok', accountId: 'acc_tt', text: 'Hi', mediaUrls, platformMetadata: {} },
    { phase: 'draft', workspaceId: 'ws1', baseUrl: 'https://antwork.test', lookups },
  ) as Promise<Loose>
const dispatch = (mediaUrls: string[], settings?: unknown) =>
  resolveTikTokDispatch({
    postId: 'p1',
    post: { platform: 'tiktok', accountId: 'acc_tt', content: { text: 'Hi', mediaUrls } },
    workspaceId: 'ws1',
    settings,
    caller: 'mcp',
    account: { platform: 'tiktok', tiktokLastSettings: STORED },
  }) as Promise<Loose>

describe('a TikTok draft with 7 PNGs', () => {
  it('is accepted: nothing says it needs a video', async () => {
    const a = await draft(pngs(7))
    expect(a.mediaRequired ?? null).toBeNull()
    expect(JSON.stringify(a)).not.toMatch(/needs? a video|only publishes video/)
  })

  it('offers the last settings without Duet or Stitch', async () => {
    const photos = (await draft(pngs(7))).settingsRequired
    expect(photos.lastUsed.summary).toContain('comments on')
    expect(photos.lastUsed.summary).not.toMatch(/duet|stitch/)
    expect((await draft(['https://x.test/no-extension'])).settingsRequired.lastUsed.summary).not.toMatch(/duet/)
    expect((await draft(['https://x.test/v.mp4'])).settingsRequired.lastUsed.summary).toMatch(/duet on/)
  })

  it('asks the photo settings: comments only', async () => {
    const choices = (await draftTikTokChoices('acc_tt', 'ws1', pngs(7))) as Loose
    expect(choices.interactions.map((i: Loose) => i.key)).toEqual(['allowComment'])
    expect(choices).not.toHaveProperty('maxVideoPostDurationSec')
    const video = (await draftTikTokChoices('acc_tt', 'ws1', ['https://x.test/v.mp4'])) as Loose
    expect(video.interactions.map((i: Loose) => i.key)).toEqual(['allowComment', 'allowDuet', 'allowStitch'])
  })

  it('goes out with those answers, and refuses a Duet', async () => {
    const answers = { privacyLevel: 'SELF_ONLY', allowComment: true, commercialContent: { enabled: false }, userConsented: true }
    expect(await dispatch(pngs(7))).toMatchObject({ ok: false, refusal: { error: 'tiktok_choices_needed' } })
    expect(await dispatch(pngs(7), answers)).toMatchObject({ ok: true, platformMetadata: { acc_tt: { allowComments: true, allowDuet: false } } })
    expect(await dispatch(pngs(7), { useLast: true, userConsented: true })).toMatchObject({ ok: true })
    const refused = await dispatch(pngs(7), { ...answers, allowDuet: true })
    expect(refused.refusal.problems[0].code).toBe('interaction_not_on_photo')
  })

  it('passes the send checks up to 35 photos, not past them or with a video', async () => {
    const check = (mediaUrls: string[]) =>
      publishBlockers(
        { id: 'p1', workspaceId: 'ws1', platform: 'tiktok', accountId: 'acc_tt', text: 'Hi', mediaUrls, platformMetadata: { acc_tt: STORED } },
        lookups,
      )
    expect(await check(pngs(1))).toBeNull()
    expect(await check(pngs(35))).toBeNull()
    expect((await check(pngs(36)))?.message).toContain('35')
    expect((await check([...pngs(1), 'https://x.test/v.mp4']))?.message).toContain('not both')
  })
})

describe('one answer for a batch of drafts', () => {
  it('covers its photo posts too, without the Duet and Stitch it gave for videos', () => {
    const answer = { privacyLevel: 'SELF_ONLY', allowComment: true, allowDuet: true, allowStitch: true, userConsented: true }
    const of = (mediaUrls: string[]) =>
      backlogTikTokSettingsFor({ platform: 'tiktok', accountId: 'acc_tt', content: { mediaUrls } }, new Map([['acc_tt', answer]]))
    expect(of(pngs(2))).toEqual({ privacyLevel: 'SELF_ONLY', allowComment: true, userConsented: true })
    expect(of(['https://x.test/v.mp4'])).toEqual(answer)
  })
})

it('reads as photos only with an image and no video', () => {
  expect(tiktokMediaKind(['image', 'image'])).toBe('photo')
  expect(tiktokMediaKind(['image', 'video'])).toBe('video')
  expect(tiktokMediaKind([])).toBe('video')
})
