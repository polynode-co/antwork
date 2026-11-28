/**
 * TikTok refuses a video's frame rate or resolution only after the whole
 * upload (`frame_rate_check_failed`, 2026-11-04). These read both off real
 * MP4 header bytes, and check that schedule and publish refuse the video first.
 */
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => {
    throw new Error('this test never reads Firestore: lookups are injected')
  },
  getAdminStorage: () => {
    throw new Error('this test never reads Storage: lookups are injected')
  },
}))

import { readVideoTrackInfo, videoOrientation } from '@/lib/platforms/common/video-metadata'
import { checkVideoPicture } from '@/lib/platforms/common/video-picture-check'
import { publishBlockers, type MediaLookups, type ReadinessPost } from '@/lib/posts/post-readiness'
import { publishVerdictView } from '@/components/workspace/compose/publish-verdict-view'

function box(type: string, ...payload: Buffer[]): Buffer {
  const body = Buffer.concat(payload)
  const header = Buffer.alloc(8)
  header.writeUInt32BE(body.length + 8, 0)
  header.write(type, 4, 'latin1')
  return Buffer.concat([header, body])
}

function tkhd(width: number, height: number, turn: 0 | 90 = 0): Buffer {
  const p = Buffer.alloc(84) // version 0
  // The matrix at 40: identity, or a quarter turn as a phone writes portrait video.
  const [a, b, c, d] = turn === 90 ? [0, 1, -1, 0] : [1, 0, 0, 1]
  p.writeInt32BE(a * 65536, 40)
  p.writeInt32BE(b * 65536, 44)
  p.writeInt32BE(c * 65536, 52)
  p.writeInt32BE(d * 65536, 56)
  p.writeUInt32BE(width * 65536, 76)
  p.writeUInt32BE(height * 65536, 80)
  return box('tkhd', p)
}

function mdhd(timescale: number): Buffer {
  const p = Buffer.alloc(24)
  p.writeUInt32BE(timescale, 12)
  return box('mdhd', p)
}

function hdlr(handler: string): Buffer {
  const p = Buffer.alloc(24)
  p.write(handler, 8, 'latin1')
  return box('hdlr', p)
}

/** One run of `count` samples, each `delta` ticks long. */
function stts(count: number, delta: number): Buffer {
  const p = Buffer.alloc(16)
  p.writeUInt32BE(1, 4)
  p.writeUInt32BE(count, 8)
  p.writeUInt32BE(delta, 12)
  return box('stts', p)
}

/** A sample description with one entry whose format is `code` (`avc1`, `mp4a`...). */
function stsd(code: string): Buffer {
  const entry = Buffer.alloc(16)
  entry.writeUInt32BE(16, 0)
  entry.write(code, 4, 'latin1')
  const head = Buffer.alloc(8)
  head.writeUInt32BE(1, 4)
  return box('stsd', head, entry)
}

function track(o: { handler: string; width: number; height: number; timescale: number; count: number; delta: number; turn?: 0 | 90; codec?: string }) {
  const stbl = o.codec ? box('stbl', stsd(o.codec), stts(o.count, o.delta)) : box('stbl', stts(o.count, o.delta))
  return box(
    'trak',
    tkhd(o.width, o.height, o.turn),
    box('mdia', mdhd(o.timescale), hdlr(o.handler), box('minf', stbl))
  )
}

/** A file: an audio track first (as many encoders write it), then the video. */
function mp4(video: { width: number; height: number; fps: number; seconds?: number; turn?: 0 | 90; videoCodec?: string; audioCodec?: string }): Buffer {
  const timescale = 90_000
  const seconds = video.seconds ?? 10
  const delta = Math.round(timescale / video.fps)
  return Buffer.concat([
    box('ftyp', Buffer.from('isom')),
    box(
      'moov',
      track({ handler: 'soun', width: 0, height: 0, timescale: 48_000, count: 470, delta: 1024, codec: video.audioCodec }),
      track({ handler: 'vide', width: video.width, height: video.height, timescale, count: Math.round(seconds * video.fps), delta, turn: video.turn, codec: video.videoCodec })
    ),
  ])
}

describe('readVideoTrackInfo', () => {
  it('reads the video track, not the audio one', () => {
    const info = readVideoTrackInfo(mp4({ width: 1080, height: 1920, fps: 30 }))
    expect(info?.width).toBe(1080)
    expect(info?.height).toBe(1920)
    expect(info?.fps).toBeCloseTo(30, 1)
  })

  it('reads the length from the video track when there is no mvhd', () => {
    expect(readVideoTrackInfo(mp4({ width: 1080, height: 1350, fps: 25, seconds: 4 }))?.durationSeconds).toBeCloseTo(4, 1)
  })

  it('reads each track\'s codec from its sample description', () => {
    const info = readVideoTrackInfo(mp4({ width: 1080, height: 1920, fps: 30, videoCodec: 'apcn', audioCodec: 'lpcm' }))
    expect(info?.videoCodec).toBe('apcn')
    expect(info?.audioCodec).toBe('lpcm')
    const plain = readVideoTrackInfo(mp4({ width: 1080, height: 1920, fps: 30 }))
    expect(plain?.videoCodec).toBeNull()
    expect(plain?.audioCodec).toBeNull()
  })

  it('reads a 120 fps slow-motion export', () => {
    expect(readVideoTrackInfo(mp4({ width: 1080, height: 1920, fps: 120 }))?.fps).toBeCloseTo(120, 0)
  })

  it('is null without a video track, and for bytes that are not an MP4', () => {
    const audioOnly = box('moov', track({ handler: 'soun', width: 0, height: 0, timescale: 48_000, count: 10, delta: 1024 }))
    expect(readVideoTrackInfo(audioOnly)).toBeNull()
    expect(readVideoTrackInfo(Buffer.from('not a video at all'))).toBeNull()
  })

  it('leaves the frame rate unknown when the samples live outside moov (fragmented MP4)', () => {
    const fragmented = box('moov', track({ handler: 'vide', width: 1080, height: 1920, timescale: 90_000, count: 0, delta: 0 }))
    expect(readVideoTrackInfo(fragmented)).toEqual({ width: 1080, height: 1920, fps: null, durationSeconds: null, quarterTurn: false, videoCodec: null, audioCodec: null })
  })
})

describe('videoOrientation (whether YouTube files it as a Short)', () => {
  it('reads the shape the video plays in', () => {
    expect(videoOrientation(readVideoTrackInfo(mp4({ width: 1080, height: 1920, fps: 30 })))).toBe('vertical')
    expect(videoOrientation(readVideoTrackInfo(mp4({ width: 1920, height: 1080, fps: 30 })))).toBe('landscape')
    expect(videoOrientation(readVideoTrackInfo(mp4({ width: 1080, height: 1080, fps: 30 })))).toBe('square')
  })

  it('turns a phone\'s portrait video, stored landscape with a quarter-turn matrix, upright', () => {
    const info = readVideoTrackInfo(mp4({ width: 1920, height: 1080, fps: 30, turn: 90 }))
    expect(info?.quarterTurn).toBe(true)
    expect(videoOrientation(info)).toBe('vertical')
  })

  it('is null when the size is unknown', () => {
    expect(videoOrientation(null)).toBeNull()
    expect(videoOrientation({ width: null, height: null, fps: null })).toBeNull()
  })
})

describe('checkVideoPicture (TikTok)', () => {
  const ok = { width: 1080, height: 1920, fps: 30 }

  it('passes a normal vertical video, and a 23.976 fps film export', () => {
    expect(checkVideoPicture('tiktok', ok)).toBeNull()
    expect(checkVideoPicture('tiktok', { ...ok, fps: 23.976 })).toBeNull()
    expect(checkVideoPicture('tiktok', { ...ok, fps: 59.94 })).toBeNull()
  })

  it('refuses a frame rate outside 23-60', () => {
    expect(checkVideoPicture('tiktok', { ...ok, fps: 120 })?.kind).toBe('frame_rate')
    expect(checkVideoPicture('tiktok', { ...ok, fps: 15 })?.message).toContain('15 frames per second')
  })

  it('refuses a side under 360 or over 4096 pixels, either orientation', () => {
    expect(checkVideoPicture('tiktok', { ...ok, width: 320, height: 240 })?.kind).toBe('resolution')
    expect(checkVideoPicture('tiktok', { ...ok, width: 7680, height: 4320 })?.kind).toBe('resolution')
    expect(checkVideoPicture('tiktok', { ...ok, width: 1920, height: 1080 })).toBeNull()
  })

  it('never blocks on what it could not read, or on a platform without a rule', () => {
    expect(checkVideoPicture('tiktok', { width: null, height: null, fps: null })).toBeNull()
    expect(checkVideoPicture('tiktok', null)).toBeNull()
    expect(checkVideoPicture('instagram', { ...ok, fps: 120 })).toBeNull()
  })
})

describe('schedule and publish refuse it first', () => {
  const VIDEO = 'https://firebasestorage.googleapis.com/v0/b/b/o/media%2Fclip.mp4?alt=media&token=t'
  const post: ReadinessPost = {
    id: 'p1',
    workspaceId: 'w1',
    platform: 'tiktok',
    accountId: 'a1',
    text: 'caption',
    mediaUrls: [VIDEO],
    platformMetadata: { a1: { privacyLevel: 'PUBLIC_TO_EVERYONE' } },
  }
  const lookups = (fps: number): MediaLookups => ({
    mediaTypes: async () => new Map(),
    mediaDurations: async () => new Map(),
    mediaFacts: async (urls: string[]) => new Map(urls.map((u) => [u, { sizeBytes: 5_000_000, width: 1080, height: 1920, fps }])),
  })

  it('refuses a 120 fps TikTok video with video_unsupported', async () => {
    const refusal = await publishBlockers(post, lookups(120))
    expect(refusal).toMatchObject({ error: 'video_unsupported', problem: 'frame_rate', fps: 120 })
  })

  it('lets a 30 fps video through, and a post whose video could not be read', async () => {
    expect((await publishBlockers(post, lookups(30)))?.error).not.toBe('video_unsupported')
    const unread: MediaLookups = { ...lookups(30), mediaFacts: async () => new Map() }
    expect((await publishBlockers(post, unread))?.error).not.toBe('video_unsupported')
  })

  it('does not read the files for a platform without a file rule', async () => {
    const read = jest.fn(async () => new Map())
    // A recorded length: without one, the file is read for YouTube's length cap (#3545).
    const recorded = async (_ws: string, urls: string[]) => new Map(urls.map((u) => [u, 30] as [string, number]))
    await publishBlockers({ ...post, platform: 'youtube' }, { ...lookups(120), mediaDurations: recorded, mediaFacts: read })
    expect(read).not.toHaveBeenCalled()
  })

  it('the composer reads the figures back', () => {
    expect(
      publishVerdictView({ blockers: [{ code: 'video_unsupported', fps: 120 }], dailyCap: null, tiktokVideoChecked: false })
        .videoUnsupported
    ).toEqual({ problem: 'frame_rate', fps: 120 })
  })
})
