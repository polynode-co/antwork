/**
 * Pins the per-platform values that were audited against the platforms' own API
 * docs in August 2026.
 *
 * The spec table sat untouched from January 2026 with a header claiming "current
 * platform limits (2024)", and several numbers had drifted into being simply
 * wrong. These assertions are the audit's receipt: each one names the constraint
 * it encodes, so a future edit that contradicts a real API limit fails here with
 * the reason attached rather than shipping and failing at a platform's door.
 *
 * Changing a value here is fine — but only alongside a doc that says so.
 */
import {
  PLATFORM_SPECS,
  isMediaTypeSupported,
  isFileSizeValid,
  isMediaRequired,
  getRequiredMediaTypes,
  detectMediaTypeFromPath,
} from '@/lib/platforms/common/media-specs'
import { CAPTION_LIMITS, PLATFORM_TEXT_LIMITS, textLimitFor } from '@/lib/platforms/common/text-validations'

const MB = 1024 ** 2
const GB = 1024 ** 3

describe('Instagram is JPEG-only', () => {
  // The Content Publishing API accepts JPEG and nothing else — no PNG, no GIF,
  // no WEBP. This matters more than it looks: `adaptImageForPlatform` converts
  // an image only when its type is NOT in `mimeTypes`, so listing PNG here
  // meant PNGs passed through unconverted, and most AI-generated images reach
  // MCP's `add_media` as `image/png`. Every one of them would have been rejected.
  it('does not list png as a supported image type', () => {
    expect(PLATFORM_SPECS.instagram.mediaTypes.image!.mimeTypes).not.toContain('image/png')
    expect(PLATFORM_SPECS.instagram.mediaTypes.image!.extensions).not.toContain('.png')
  })

  it('still lets a user attach a png, because we transcode it', () => {
    // The spec says what Instagram accepts; it is not the same question as
    // what the composer may accept. `adaptImageForPlatform` converts a PNG to
    // JPEG on the way out, so refusing the upload would be a worse answer than
    // the bug this fixes.
    expect(isMediaTypeSupported('instagram', 'image', '.png', 'image/png')).toBe(true)
    expect(isMediaTypeSupported('instagram', 'image', '.jpg', 'image/jpeg')).toBe(true)
  })

  it('does not accept a gif, which nothing transcodes', () => {
    expect(isMediaTypeSupported('instagram', 'gif', '.gif', 'image/gif')).toBe(false)
  })
})

describe('what the composer will accept for a platform', () => {
  // `isMediaTypeSupported` is the composer's upload gate (via
  // validateMediaForPlatform → upload-media-modal). Anything accepted here that
  // the platform does not take natively must be something sharp can decode, or
  // `adaptImageForPlatform` fails open and the raw file is rejected on arrival.
  // sharp decodes jpeg, png, webp, tiff, gif, svg, heif, raw — notably NOT bmp.

  it('accepts webp, which sharp converts', () => {
    for (const platform of ['instagram', 'linkedin', 'threads', 'pinterest']) {
      expect(isMediaTypeSupported(platform, 'image', '.webp', 'image/webp')).toBe(true)
    }
  })

  it('accepts avif, which sharp converts via heif', () => {
    // No platform takes AVIF natively, so this is entirely down to the
    // transcode. The compose picker offers it, and used to offer it while
    // every platform refused the file the moment it was chosen.
    for (const platform of Object.keys(PLATFORM_SPECS)) {
      const takesImages = Boolean(PLATFORM_SPECS[platform].mediaTypes.image)
      expect(isMediaTypeSupported(platform, 'image', '.avif', 'image/avif')).toBe(takesImages)
    }
  })

  it('classifies avif as an image, so media guards see it', () => {
    // Left unclassified, every "requires an image" check reads "no media
    // attached" and refuses a post that has one.
    expect(detectMediaTypeFromPath('/workspaces/w/media/photo.avif')).toBe('image')
  })

  it('does not accept apng, which would lose its animation', () => {
    expect(isMediaTypeSupported('instagram', 'image', '.apng', 'image/apng')).toBe(false)
  })

  it('does not accept bmp, which sharp cannot decode', () => {
    for (const platform of ['instagram', 'linkedin', 'threads', 'pinterest', 'x']) {
      expect(isMediaTypeSupported(platform, 'image', '.bmp', 'image/bmp')).toBe(false)
    }
  })

  it('still accepts bmp for Facebook, which takes it natively', () => {
    expect(isMediaTypeSupported('facebook', 'image', '.bmp', 'image/bmp')).toBe(true)
  })

  it('does not loosen video, which nothing re-encodes', () => {
    expect(isMediaTypeSupported('tiktok', 'video', '.webm', 'video/webm')).toBe(false)
    expect(isMediaTypeSupported('linkedin', 'video', '.mov', 'video/quicktime')).toBe(false)
    expect(isMediaTypeSupported('instagram', 'video', '.mp4', 'video/mp4')).toBe(true)
  })

  it('caps video at 300 MB, not 1 GB', () => {
    expect(isFileSizeValid('instagram', 'video', 300 * MB)).toBe(true)
    expect(isFileSizeValid('instagram', 'video', 301 * MB)).toBe(false)
  })
})

describe('audited size limits', () => {
  it('Facebook images cap at 4 MB', () => {
    expect(isFileSizeValid('facebook', 'image', 4 * MB)).toBe(true)
    expect(isFileSizeValid('facebook', 'image', 5 * MB)).toBe(false)
  })

  it('X images cap at 5 MB and video at 512 MB', () => {
    expect(isFileSizeValid('x', 'image', 5 * MB)).toBe(true)
    expect(isFileSizeValid('x', 'image', 6 * MB)).toBe(false)
    expect(isFileSizeValid('x', 'video', 512 * MB)).toBe(true)
  })

  it('TikTok video caps at 4 GB', () => {
    expect(isFileSizeValid('tiktok', 'video', 4 * GB)).toBe(true)
    expect(isFileSizeValid('tiktok', 'video', 4 * GB + 1)).toBe(false)
  })

  it('Threads images cap at 8 MB and video at 1 GB', () => {
    expect(isFileSizeValid('threads', 'image', 8 * MB)).toBe(true)
    expect(isFileSizeValid('threads', 'video', 1 * GB)).toBe(true)
  })

  // Bluesky's own image cap is 1,000,000 bytes, far under a phone photo, so
  // the composer takes Antwork's 10 MB and the publisher re-encodes to fit
  // (bluesky/media.ts). Video is Bluesky's real cap: 100 MB, 3 minutes.
  it('Bluesky takes 10 MB images (re-encoded at publish), 100 MB video of 3 minutes, mp4 only', () => {
    expect(isFileSizeValid('bluesky', 'image', 10 * MB)).toBe(true)
    expect(isFileSizeValid('bluesky', 'video', 100 * MB)).toBe(true)
    expect(isFileSizeValid('bluesky', 'video', 100 * MB + 1)).toBe(false)
    expect(PLATFORM_SPECS.bluesky.mediaTypes.video!.maxDurationSeconds).toBe(180)
    expect(PLATFORM_SPECS.bluesky.mediaTypes.video!.extensions).toEqual(['.mp4'])
    expect(PLATFORM_SPECS.bluesky.mediaTypes.image!.maxItemsPerPost).toBe(4)
  })
})

describe('audited formats', () => {
  it('LinkedIn video is MP4 only', () => {
    expect(PLATFORM_SPECS.linkedin.mediaTypes.video!.extensions).toEqual(['.mp4'])
    expect(isMediaTypeSupported('linkedin', 'video', '.webm', 'video/webm')).toBe(false)
  })

  it('X accepts webp images', () => {
    expect(isMediaTypeSupported('x', 'image', '.webp', 'image/webp')).toBe(true)
  })

  it('only X and LinkedIn take documents', () => {
    const withDocs = Object.entries(PLATFORM_SPECS)
      .filter(([, spec]) => spec.mediaTypes.document)
      .map(([name]) => name)
      .sort()
    expect(withDocs).toEqual(['linkedin', 'x'])
  })
})

describe('media requirements', () => {
  // These four drive every publish guard in both surfaces. TikTok and YouTube
  // want a video specifically — an image does not satisfy them, which is the
  // distinction posts/create gets wrong and the compose bar gets right.
  it.each([
    ['tiktok', ['video']],
    ['youtube', ['video']],
    ['instagram', ['image', 'video']],
    ['pinterest', ['image', 'video']],
  ])('%s requires media', (platform, required) => {
    expect(isMediaRequired(platform)).toBe(true)
    expect(getRequiredMediaTypes(platform).sort()).toEqual(required)
  })

  it.each(['x', 'linkedin', 'facebook', 'threads'])('%s publishes text-only', platform => {
    expect(isMediaRequired(platform)).toBe(false)
  })
})

describe('caption limits', () => {
  it('holds a Telegram post with media to the 1024-character caption', () => {
    expect(CAPTION_LIMITS).toEqual({ telegram: 1024 })
    expect(textLimitFor('telegram', false)).toBe(4096)
    expect(textLimitFor('telegram', true)).toBe(1024)
    // Platforms without a caption limit keep theirs with media.
    expect(textLimitFor('instagram', true)).toBe(2200)
  })

  it('Telegram takes 10 MB photos and 50 MB mp4 videos, mixed, up to ten', () => {
    expect(isFileSizeValid('telegram', 'image', 10 * MB)).toBe(true)
    expect(isFileSizeValid('telegram', 'image', 10 * MB + 1)).toBe(false)
    expect(isFileSizeValid('telegram', 'video', 50 * MB)).toBe(true)
    expect(isFileSizeValid('telegram', 'video', 50 * MB + 1)).toBe(false)
    expect(PLATFORM_SPECS.telegram.maxTotalItems).toBe(10)
    expect(PLATFORM_SPECS.telegram.canMixImageAndVideo).toBe(true)
  })

  it('Slack takes files up to 1 GB, images and videos mixed, ten to a message', () => {
    // "Members and guests can add files up to 1GB in size" and "up to 10
    // files" in one message: slack.com/help/articles/201330736 (Add files to Slack).
    expect(isFileSizeValid('slack', 'image', 1024 * MB)).toBe(true)
    expect(isFileSizeValid('slack', 'video', 1024 * MB + 1)).toBe(false)
    expect(PLATFORM_SPECS.slack.maxTotalItems).toBe(10)
    expect(PLATFORM_SPECS.slack.canMixImageAndVideo).toBe(true)
    // No caption limit: the text of a message with files is the same message.
    expect(textLimitFor('slack', true)).toBe(4000)
  })
})

describe('text limits', () => {
  it('matches each platform’s documented cap', () => {
    expect(PLATFORM_TEXT_LIMITS).toEqual({
      x: 280, // weighted: URLs cost 23, emoji and CJK cost 2
      linkedin: 3000,
      facebook: 63206, // not stated in Meta's docs; long-standing community figure
      threads: 500,
      instagram: 2200,
      youtube: 5000, // the DESCRIPTION cap; the title cap is 100
      tiktok: 2200, // was 4000, which was never a TikTok number
      pinterest: 800, // the pin DESCRIPTION cap; the title cap is 100
      bluesky: 300, // GRAPHEMES, not characters; see bluesky-grapheme-count.test.ts
      discord: 2000, // message `content`; discord.com/developers/docs/resources/webhook#execute-webhook
      mastodon: 500, // the default; each server sets its own (mastodon-count.test.ts)
      telegram: 4096, // a text message; a caption on media is 1024 (captionLimits)
      google_business: 1500, // a local post's `summary`; support.google.com/business/answer/7342169
      slack: 4000, // chat.postMessage `text`: "limit the text field to 4,000 characters"; docs.slack.dev/reference/methods/chat.postMessage
    })
  })
})
