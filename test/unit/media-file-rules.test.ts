/**
 * The file rules schedule and publish now check before anything is sent:
 * size caps nothing re-encodes, Instagram's feed-image aspect ratio, TikTok's
 * frame rate and resolution. Unknown never blocks.
 */
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => {
    throw new Error('this test never reads Firestore: lookups are injected')
  },
  getAdminStorage: () => {
    throw new Error('this test never reads Storage: lookups are injected')
  },
}))

import {
  BLUESKY_VIDEO_MAX_BYTES,
  DISCORD_ATTACHMENT_MAX_BYTES,
  TELEGRAM_VIDEO_MAX_BYTES,
  checkMediaFiles,
  mediaFactsNeeded,
  type MediaFacts,
} from '@/lib/platforms/common/media-file-rules'
import { publishBlockers, type MediaLookups, type ReadinessPost } from '@/lib/posts/post-readiness'
import { publishVerdictView } from '@/components/workspace/compose/publish-verdict-view'

const MB = 1024 * 1024
const IMG = 'https://firebasestorage.googleapis.com/v0/b/b/o/media%2Fphoto.jpg?alt=media&token=t'
const VID = 'https://firebasestorage.googleapis.com/v0/b/b/o/media%2Fclip.mp4?alt=media&token=t'
const facts = (f: Partial<MediaFacts>): MediaFacts => ({ sizeBytes: null, width: null, height: null, fps: null, ...f })
const one = (url: string, f: Partial<MediaFacts>) => new Map([[url, facts(f)]])

describe('size caps nothing re-encodes', () => {
  it('Discord refuses any file over 10 MB', () => {
    const p = checkMediaFiles('discord', [{ url: IMG, type: 'image' }], one(IMG, { sizeBytes: 12 * MB }))
    expect(p?.error).toBe('media_too_large')
    expect(p?.figures).toEqual({ sizeBytes: 12 * MB, maxSizeBytes: DISCORD_ATTACHMENT_MAX_BYTES })
    expect(checkMediaFiles('discord', [{ url: IMG, type: 'image' }], one(IMG, { sizeBytes: 9 * MB }))).toBeNull()
  })

  it('Telegram and Bluesky refuse only videos: their images are re-encoded to fit', () => {
    expect(checkMediaFiles('telegram', [{ url: VID, type: 'video' }], one(VID, { sizeBytes: TELEGRAM_VIDEO_MAX_BYTES + 1 }))?.error).toBe('media_too_large')
    expect(checkMediaFiles('bluesky', [{ url: VID, type: 'video' }], one(VID, { sizeBytes: BLUESKY_VIDEO_MAX_BYTES + 1 }))?.error).toBe('media_too_large')
    expect(checkMediaFiles('telegram', [{ url: IMG, type: 'image' }], one(IMG, { sizeBytes: 30 * MB }))).toBeNull()
    expect(checkMediaFiles('bluesky', [{ url: IMG, type: 'image' }], one(IMG, { sizeBytes: 30 * MB }))).toBeNull()
  })

  it('an unknown size never blocks', () => {
    expect(checkMediaFiles('discord', [{ url: IMG, type: 'image' }], one(IMG, {}))).toBeNull()
    expect(checkMediaFiles('discord', [{ url: IMG, type: 'image' }], new Map())).toBeNull()
  })
})

describe("Instagram's feed-image aspect ratio", () => {
  const check = (width: number, height: number, story = false) =>
    checkMediaFiles('instagram', [{ url: IMG, type: 'image' }], one(IMG, { width, height }), { instagramStory: story })

  it('takes 4:5, square and 1.91:1', () => {
    expect(check(1080, 1350)).toBeNull()
    expect(check(1080, 1080)).toBeNull()
    expect(check(1080, 566)).toBeNull()
  })

  it('refuses a 9:16 or a panorama in the feed, but not in a story', () => {
    expect(check(1080, 1920)?.error).toBe('image_aspect_ratio')
    expect(check(3000, 1000)?.error).toBe('image_aspect_ratio')
    expect(check(1080, 1920, true)).toBeNull()
  })

  it('reads image sizes only where a rule needs them', () => {
    expect(mediaFactsNeeded('instagram', [{ url: IMG, type: 'image' }])).toEqual({ any: true, imageSize: true })
    expect(mediaFactsNeeded('instagram', [{ url: IMG, type: 'image' }], { instagramStory: true }).any).toBe(false)
    expect(mediaFactsNeeded('linkedin', [{ url: IMG, type: 'image' }]).any).toBe(false)
    expect(mediaFactsNeeded('discord', [{ url: IMG, type: 'image' }])).toEqual({ any: true, imageSize: false })
  })
})

describe('schedule and publish refuse them first', () => {
  const post = (platform: string, url: string, metadata?: Record<string, unknown>): ReadinessPost => ({
    id: 'p1',
    workspaceId: 'w1',
    platform,
    accountId: 'a1',
    text: 'caption',
    mediaUrls: [url],
    platformMetadata: metadata ?? {},
  })
  const lookups = (f: Partial<MediaFacts>): MediaLookups => ({
    mediaTypes: async () => new Map(),
    mediaDurations: async () => new Map(),
    mediaFacts: async (urls: string[]) => new Map(urls.map((u) => [u, facts(f)])),
  })

  it('a 9:16 image to the Instagram feed is image_aspect_ratio, as a story it goes', async () => {
    expect(await publishBlockers(post('instagram', IMG), lookups({ width: 1080, height: 1920 }))).toMatchObject({
      error: 'image_aspect_ratio',
      width: 1080,
      height: 1920,
    })
    const story = post('instagram', IMG, { a1: { publishType: 'story' } })
    expect((await publishBlockers(story, lookups({ width: 1080, height: 1920 })))?.error).not.toBe('image_aspect_ratio')
  })

  it('a 60 MB Telegram video is media_too_large', async () => {
    expect(await publishBlockers(post('telegram', VID), lookups({ sizeBytes: 60 * MB }))).toMatchObject({
      error: 'media_too_large',
      sizeBytes: 60 * MB,
      maxSizeBytes: TELEGRAM_VIDEO_MAX_BYTES,
    })
  })

  it('the composer reads the figures back', () => {
    const view = (code: string, figures: Record<string, number>) =>
      publishVerdictView({ blockers: [{ code, ...figures }], dailyCap: null, tiktokVideoChecked: false }).mediaFile
    expect(view('media_too_large', { sizeBytes: 12, maxSizeBytes: 10 })).toEqual({ problem: 'too_large', sizeBytes: 12, maxSizeBytes: 10 })
    expect(view('image_aspect_ratio', { width: 1080, height: 1920 })).toEqual({ problem: 'aspect_ratio', width: 1080, height: 1920 })
  })
})
