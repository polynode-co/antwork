/**
 * A Facebook feed post is photos or one video, never both.
 *
 * Meta's Pages API publishes a multi-photo post as unpublished photo uploads
 * plus `attached_media` of their ids on `/{page-id}/feed`; a video post is its
 * own call to `/{page-id}/videos`. Our publisher looped the attachments, and on
 * reaching a video published only the video and returned, so the photos were
 * discarded with no error. Pinned here: the shared rule, the composer, the
 * server-side create path and the publisher all refuse it, and the publisher's
 * refusal is a preflight one (no retry, no `$exception`).
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const files: Record<string, { exists: boolean; contentType: string }> = {}
const bucket = {
  file: (path: string) => ({
    exists: async () => [files[path]?.exists ?? false],
    download: async () => [Buffer.from('bytes')],
    getMetadata: async () => [{ contentType: files[path]?.contentType }],
  }),
}

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({ collection: () => ({ doc: () => ({ update: jest.fn() }) }) }),
  getAdminStorage: () => ({ bucket: () => bucket }),
}))
jest.mock('@/lib/platforms/common/image-processor', () => ({
  adaptImageForPlatform: async (buffer: Buffer, _p: string, contentType: string) => ({
    buffer,
    contentType,
    wasProcessed: false,
  }),
}))

import {
  findMediaMixProblem,
  findMediaMixProblemForUrls,
  mediaMixMessage,
} from '@/lib/platforms/common/media-specs'
import { publishToFacebook } from '@/lib/platforms/facebook/publisher'
import { isPreflightRejection } from '@/lib/platforms/common/error-parser'
import type { ScheduledPost, SocialAccount } from '@/types/database'
import rules from '@/lib/platforms/common/platform-rules.json'
import en from '@/messages/en.json'
import es from '@/messages/es.json'

const storageUrl = (name: string) =>
  `https://firebasestorage.googleapis.com/v0/b/bkt/o/${encodeURIComponent(`workspaces/ws/media/${name}`)}?alt=media&token=t`

const PHOTO_A = storageUrl('a.jpg')
const PHOTO_B = storageUrl('b.png')
const VIDEO_A = storageUrl('clip.mp4')
const VIDEO_B = storageUrl('other.mov')

const MIX_MESSAGE = 'Facebook posts take photos or one video, not both. Remove the video or the photos.'

describe('the shared rule', () => {
  it('blocks photos with a video', () => {
    const mix = findMediaMixProblemForUrls('facebook', [PHOTO_A, VIDEO_A, PHOTO_B])
    expect(mix).toEqual({ kind: 'photos_and_video', videoCount: 1, photoCount: 2 })
    expect(mediaMixMessage('facebook', mix!)).toBe(MIX_MESSAGE)
  })

  it('blocks two videos', () => {
    const mix = findMediaMixProblemForUrls('facebook', [VIDEO_A, VIDEO_B])
    expect(mix?.kind).toBe('multiple_videos')
    expect(mediaMixMessage('facebook', mix!)).toContain('2 videos')
  })

  it('lets photos alone through, up to the platform max', () => {
    expect(findMediaMixProblemForUrls('facebook', Array(10).fill(PHOTO_A))).toBeNull()
  })

  it('lets one video through', () => {
    expect(findMediaMixProblemForUrls('facebook', [VIDEO_A])).toBeNull()
  })

  it('counts a GIF as a photo and ignores what it cannot classify', () => {
    expect(findMediaMixProblem('facebook', ['gif', 'video'])?.kind).toBe('photos_and_video')
    expect(findMediaMixProblem('facebook', [null, 'video'])).toBeNull()
  })

  it('applies only to the platforms listed in photosOrOneVideo', () => {
    // Bluesky's embed is one of images OR one video, never both.
    expect(rules.photosOrOneVideo).toEqual(['facebook', 'bluesky', 'mastodon', 'tiktok'])
    expect(findMediaMixProblemForUrls('instagram', [PHOTO_A, VIDEO_A])).toBeNull()
    expect(findMediaMixProblemForUrls('threads', [PHOTO_A, VIDEO_A])).toBeNull()
    expect(findMediaMixProblemForUrls('linkedin', [PHOTO_A, VIDEO_A])).toBeNull()
  })

  it('agrees with the data it enforces', () => {
    for (const platform of rules.photosOrOneVideo) {
      const spec = (rules.platforms as Record<string, { canMixImageAndVideo: boolean; mediaTypes: { video?: { maxItemsPerPost: number } } }>)[platform]
      expect(spec.canMixImageAndVideo).toBe(false)
      expect(spec.mediaTypes.video?.maxItemsPerPost).toBe(1)
    }
  })
})

describe('every surface that checks media runs it', () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')

  it('the composer validation bar blocks on it', () => {
    const bar = read('src/components/workspace/compose/validation-bar.tsx')
    const block = bar.slice(bar.indexOf('findMediaMixProblemForUrls(platformName'), bar.indexOf('// Validate platform-specific configuration'))
    expect(block).toContain('mediaValid = false')
    expect(block).toContain("t('photosAndVideo'")
    expect(block).toContain("t('multipleVideos'")
  })

  it('ships the composer copy in both locales', () => {
    const enV = (en as unknown as { compose: { validation: Record<string, string> } }).compose.validation
    const esV = (es as unknown as { compose: { validation: Record<string, string> } }).compose.validation
    expect(enV.photosAndVideo.replace('{platform}', 'Facebook')).toBe(MIX_MESSAGE)
    for (const key of ['photosAndVideo', 'multipleVideos']) {
      expect(esV[key]).toBeTruthy()
      expect(esV[key]).not.toBe(enV[key])
    }
  })

  it('posts/create refuses the target before writing it', () => {
    const create = read('src/lib/posts/create-posts.ts')
    expect(create).toMatch(/findMediaMixProblemForUrls\(platform, mediaUrls\)[\s\S]{0,200}reject\(target, 'unsupported_media'/)
  })
})

describe('the publisher', () => {
  const account = {
    id: 'acc-fb',
    accountId: 'PAGE1',
    accountName: 'Bakery',
    accessToken: 'page-token',
    platform: 'facebook',
  } as unknown as SocialAccount

  const post = (mediaUrls: string[]) =>
    ({ id: 'p1', platform: 'facebook', accountId: 'acc-fb', content: { text: 'Fresh bread', mediaUrls } }) as unknown as ScheduledPost

  let calls: string[]
  beforeEach(() => {
    calls = []
    for (const k of Object.keys(files)) delete files[k]
    files['workspaces/ws/media/a.jpg'] = { exists: true, contentType: 'image/jpeg' }
    files['workspaces/ws/media/b.png'] = { exists: true, contentType: 'image/png' }
    files['workspaces/ws/media/clip.mp4'] = { exists: true, contentType: 'video/mp4' }
    files['workspaces/ws/media/other.mov'] = { exists: true, contentType: 'video/quicktime' }
    global.fetch = jest.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push(String(url))
      // Videos go up in chunks (`facebook/video-upload.ts`): start, then finish.
      if (String(url).includes('graph-video.facebook.com')) {
        const phase = init?.body instanceof URLSearchParams ? init.body.get('upload_phase') : null
        const body =
          phase === 'start'
            ? { video_id: 'PAGE1_video', upload_session_id: 'S1', start_offset: '0', end_offset: '0' }
            : { success: true }
        return { ok: true, status: 200, text: async () => JSON.stringify(body) } as Response
      }
      const id = String(url).includes('/photos') ? `photo-${calls.length}` : 'PAGE1_post'
      return { ok: true, status: 200, json: async () => ({ id }), text: async () => '' } as Response
    }) as unknown as typeof fetch
    jest.spyOn(console, 'log').mockImplementation(() => {})
  })
  afterEach(() => jest.restoreAllMocks())

  it('refuses photos with a video instead of publishing the video alone', async () => {
    const err = await publishToFacebook(account, post([PHOTO_A, VIDEO_A, PHOTO_B])).catch(e => e)
    expect(isPreflightRejection(err)).toBe(true)
    expect(err.message).toBe(MIX_MESSAGE)
    expect(calls).toEqual([])
  })

  it('refuses two videos', async () => {
    const err = await publishToFacebook(account, post([VIDEO_A, VIDEO_B])).catch(e => e)
    expect(isPreflightRejection(err)).toBe(true)
    expect(calls).toEqual([])
  })

  it('still publishes photos as one multi-photo feed post', async () => {
    const result = await publishToFacebook(account, post([PHOTO_A, PHOTO_B]))
    expect(calls.filter(u => u.endsWith('/PAGE1/photos'))).toHaveLength(2)
    expect(calls[calls.length - 1]).toMatch(/\/PAGE1\/feed$/)
    expect(result?.postId).toBe('PAGE1_post')
  })

  it('still publishes one video through /videos, uploaded in chunks', async () => {
    const result = await publishToFacebook(account, post([VIDEO_A]))
    expect(calls).toEqual([
      'https://graph-video.facebook.com/v21.0/PAGE1/videos',
      'https://graph-video.facebook.com/v21.0/PAGE1/videos',
    ])
    expect(result?.postId).toBe('PAGE1_video')
  })
})
