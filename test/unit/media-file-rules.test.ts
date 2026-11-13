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
  INSTAGRAM_VIDEO_MAX_BYTES,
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

describe('Instagram videos it would accept and then fail to process', () => {
  const ig = (f: Partial<MediaFacts>, story = false) =>
    checkMediaFiles('instagram', [{ url: VID, type: 'video' }], one(VID, f), { instagramStory: story })

  it('refuses ProRes video and PCM sound, which Instagram never processes', () => {
    expect(ig({ videoCodec: 'apcn' })).toMatchObject({ error: 'video_unsupported', problem: 'codec' })
    expect(ig({ videoCodec: 'apcn' })?.message).toMatch(/ProRes.*H\.264/)
    expect(ig({ videoCodec: 'avc1', audioCodec: 'lpcm' })).toMatchObject({ problem: 'audio_codec' })
    expect(ig({ videoCodec: 'hvc1', audioCodec: 'lpcm' }, true)?.problem).toBe('audio_codec')
  })

  it('refuses more than 60 fps, and lets 59.94 and 60 through', () => {
    expect(ig({ fps: 120 })).toMatchObject({ problem: 'frame_rate', figures: { fps: 120, maxFps: 60 } })
    expect(ig({ fps: 60.2 })).toBeNull()
    expect(ig({ fps: 59.94 })).toBeNull()
  })

  it('lets H.264 or HEVC with AAC through, and an unfamiliar or unread code', () => {
    expect(ig({ videoCodec: 'avc1', audioCodec: 'mp4a', fps: 30 })).toBeNull()
    expect(ig({ videoCodec: 'hvc1', audioCodec: 'mp4a' })).toBeNull()
    expect(ig({ videoCodec: 'dvh1' })).toBeNull()
    expect(ig({ videoCodec: null, audioCodec: null })).toBeNull()
  })

  it('leaves other platforms alone', () => {
    expect(checkMediaFiles('youtube', [{ url: VID, type: 'video' }], one(VID, { videoCodec: 'apcn' }))).toBeNull()
  })

  it('refuses a ~119 Mbps export (60.5 MB over 4.07 s)', () => {
    const p = ig({ sizeBytes: 60_546_151, durationSeconds: 4.074667 })
    expect(p?.error).toBe('video_unsupported')
    expect(p?.problem).toBe('bitrate')
    expect(p?.figures).toEqual({ bitrateMbps: 119, maxBitrateMbps: 25 })
    expect(p?.message).toMatch(/Re-export/)
  })

  it('refuses it in a story too', () => {
    expect(ig({ sizeBytes: 60_546_151, durationSeconds: 4.07 }, true)?.problem).toBe('bitrate')
  })

  it('lets a normal export through, and a video right at the cap', () => {
    expect(ig({ sizeBytes: 10 * MB, durationSeconds: 10 })).toBeNull()
    expect(ig({ sizeBytes: (25_000_000 / 8) * 30, durationSeconds: 30 })).toBeNull()
  })

  it('never blocks on an unknown length', () => {
    expect(ig({ sizeBytes: 200 * MB, durationSeconds: null })).toBeNull()
    expect(ig({ sizeBytes: 200 * MB })).toBeNull()
  })

  it('refuses a video over 300 MB', () => {
    const p = ig({ sizeBytes: 310 * MB, durationSeconds: 900 })
    expect(p?.error).toBe('media_too_large')
    expect(p?.figures).toEqual({ sizeBytes: 310 * MB, maxSizeBytes: INSTAGRAM_VIDEO_MAX_BYTES })
  })

  it('reads the files of an Instagram post with a video', () => {
    expect(mediaFactsNeeded('instagram', [{ url: VID, type: 'video' }], { instagramStory: true }).any).toBe(true)
  })
})

describe('a cut-off upload', () => {
  it('is refused on any platform that reads the file, before its size or bitrate', () => {
    for (const platform of ['instagram', 'tiktok', 'telegram']) {
      const p = checkMediaFiles(platform, [{ url: VID, type: 'video' }], one(VID, { truncated: true, sizeBytes: 3 * MB, durationSeconds: 1 }))
      expect(p).toMatchObject({ error: 'video_unsupported', problem: 'incomplete', mediaUrl: VID })
      expect(p?.message).toMatch(/incomplete.*Upload the file again/)
    }
    expect(checkMediaFiles('instagram', [{ url: VID, type: 'video' }], one(VID, { truncated: false, sizeBytes: 3 * MB, durationSeconds: 30 }))).toBeNull()
  })
})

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
