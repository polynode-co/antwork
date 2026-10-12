import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  buildTikTokPhotoInitBody,
  tiktokPullUrl,
  TIKTOK_PHOTO_MAX_IMAGES,
  TIKTOK_PHOTO_INIT_ENDPOINT,
} from '@/lib/platforms/tiktok/photo'
import { getPlatformSpecs, getRequiredMediaTypes, canMixMediaTypes } from '@/lib/platforms/common/media-specs'
import { parsePlatformError, wasRecognised } from '@/lib/platforms'
import { failureKind } from '@/lib/posts/failure-kind'
import rules from '@/lib/platforms/common/platform-rules.json'

/**
 * TikTok photo posts: a carousel of 1-35 images through `content/init`,
 * PULL_FROM_URL, with every image served from antwork.io.
 */
describe('TikTok photo posts', () => {
  describe('the content/init request', () => {
    const body = buildTikTokPhotoInitBody({
      imageUrls: ['https://antwork.io/a', 'https://antwork.io/b'],
      description: 'Two photos #fyp',
      privacyLevel: 'SELF_ONLY',
      disableComment: true,
      config: { brandedContent: false, brandOrganic: true, aiGenerated: true },
    })

    it('is a Direct Post of PHOTO pulled from our URLs', () => {
      expect(TIKTOK_PHOTO_INIT_ENDPOINT).toBe('https://open.tiktokapis.com/v2/post/publish/content/init/')
      expect(body.post_mode).toBe('DIRECT_POST')
      expect(body.media_type).toBe('PHOTO')
      expect(body.source_info).toEqual({
        source: 'PULL_FROM_URL',
        photo_images: ['https://antwork.io/a', 'https://antwork.io/b'],
        photo_cover_index: 0,
      })
    })

    it('puts the caption in description, never the 90-character title', () => {
      expect(body.post_info.description).toBe('Two photos #fyp')
      expect(body.post_info).not.toHaveProperty('title')
    })

    it('carries the creator_info-checked privacy and the disclosure toggles', () => {
      expect(body.post_info.privacy_level).toBe('SELF_ONLY')
      expect(body.post_info.disable_comment).toBe(true)
      expect(body.post_info.brand_content_toggle).toBe(false)
      expect(body.post_info.brand_organic_toggle).toBe(true)
      expect(body.post_info.auto_add_music).toBe(true)
      // Top level for photos, per TikTok's photo reference.
      expect(body.is_aigc).toBe(true)
    })

    it('omits an empty caption', () => {
      const empty = buildTikTokPhotoInitBody({
        imageUrls: ['https://antwork.io/a'],
        description: '',
        privacyLevel: 'SELF_ONLY',
        disableComment: true,
        config: {},
      })
      expect(empty.post_info).not.toHaveProperty('description')
      expect(empty.is_aigc).toBe(false)
    })
  })

  describe('the URL TikTok pulls from', () => {
    it('is on our verified domain and resolves back to the Storage object', () => {
      const storage = 'https://storage.googleapis.com/bucket/workspaces%2Fw1%2Fphoto.jpg'
      const url = new URL(tiktokPullUrl('https://antwork.io/', storage))
      expect(url.origin).toBe('https://antwork.io')
      expect(url.pathname).toBe('/api/image/proxy')
      expect(url.searchParams.get('url')).toBe(storage)
    })
  })

  describe('web-side rules', () => {
    const tiktok = getPlatformSpecs('tiktok')!

    it('accepts up to 35 photos, or one video, never both', () => {
      expect(tiktok.mediaTypes.image?.maxItemsPerPost).toBe(TIKTOK_PHOTO_MAX_IMAGES)
      expect([...new Set(tiktok.mediaTypes.image?.mimeTypes)]).toEqual(['image/jpeg', 'image/webp'])
      expect(tiktok.mediaTypes.image?.maxSizeBytes).toBe(20 * 1024 * 1024)
      expect(tiktok.mediaTypes.video?.maxItemsPerPost).toBe(1)
      expect(canMixMediaTypes('tiktok', 'image', 'video')).toBe(false)
    })

    it('asks for an image or a video, not only a video', () => {
      expect(getRequiredMediaTypes('tiktok').sort()).toEqual(['image', 'video'])
    })

    it('leaves platform-rules.json (mirrored into the frozen agent-service) untouched', () => {
      // Remove this test with the overlay once the HOLD rules PR merges.
      expect((rules.platforms.tiktok.mediaTypes as Record<string, unknown>).image).toBeUndefined()
    })
  })

  describe('url_ownership_unverified', () => {
    const ERR =
      'TikTok API error (403): {"error":{"code":"url_ownership_unverified","message":"Please verify the domain or URL prefix"}}'

    it('is recognised, and never tells the user to reconnect', () => {
      const parsed = parsePlatformError(new Error(ERR), 'tiktok')
      expect(wasRecognised(parsed)).toBe(true)
      expect(parsed.actionableAdvice.toLowerCase()).not.toContain('reconnect')
    })

    it('is our side of the integration', () => {
      const parsed = parsePlatformError(new Error(ERR), 'tiktok')
      expect(failureKind('tiktok', parsed)).toBe('ours')
    })
  })

  describe('the publisher', () => {
    const PUBLISHER = readFileSync(join(process.cwd(), 'src/lib/platforms/tiktok/publisher.ts'), 'utf8')

    it('refuses a post that mixes photos and a video instead of dropping one', () => {
      expect(PUBLISHER).toMatch(/videos\.length > 0 && images\.length > 0\)\s*\{\s*throw new PreflightRejectionError/)
    })

    it('adapts every photo for TikTok and polls the same status endpoint as video', () => {
      expect(PUBLISHER).toContain("adaptAndUploadForPlatform(image.path, 'tiktok'")
      expect(PUBLISHER).toContain('return awaitTikTokPublish(account, publishId, null)')
      expect(PUBLISHER).toContain('return awaitTikTokPublish(account, publishId, videoIdFromUpload)')
    })
  })
})
