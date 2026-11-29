import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readYouTubeConfig, youtubeVideoTags } from '@/lib/platforms/youtube/config'
import { constructPlatformUrl } from '@/lib/platforms/common/url-constructor'
import { getPlatformSpecs, shortsMaxDurationSeconds } from '@/lib/platforms/common/media-specs'
import { MAX_VIDEO_PDF_UPLOAD_BYTES, formatUploadCap } from '@/lib/media/upload-limits'
import type { SocialAccount } from '@/types/database'

/**
 * YouTube meant "Shorts" here for most of this integration's life: anything
 * over three minutes was refused, `#Shorts` was appended to the title, the
 * description and the tags unconditionally, the category was always 22, and
 * the permalink was always `/shorts/`.
 *
 * None of that was YouTube's rule. Three minutes is where YouTube stops
 * classifying an upload as a Short, not a limit on uploading.
 */

describe('the rules file describes YouTube, not Shorts', () => {
  const video = getPlatformSpecs('youtube')!.mediaTypes.video!

  it('is named for the platform', () => {
    expect(getPlatformSpecs('youtube')!.displayName).toBe('YouTube')
  })

  it('caps duration at YouTube\'s own ceiling rather than the Shorts boundary', () => {
    expect(video.maxDurationSeconds).toBe(43_200) // 12 hours
  })

  it('keeps the Shorts boundary as a separate, clearly-named thing', () => {
    // The whole defect was these two being one number. Whatever they are, they
    // must not be the same field again.
    expect(shortsMaxDurationSeconds('youtube')).toBe(180)
    expect(shortsMaxDurationSeconds('youtube')).not.toBe(video.maxDurationSeconds)
  })

  it('no longer claims only vertical video is acceptable', () => {
    expect(video.aspectRatios).toContain('16:9')
  })

  it('states a size we can actually deliver', () => {
    // It said 256 GB — YouTube's limit copied into a field that describes
    // ours. Nothing here could have delivered a fraction of that.
    expect(video.maxSizeBytes).toBe(MAX_VIDEO_PDF_UPLOAD_BYTES)
    expect(video.maxSizeBytes).toBeLessThan(2 * 1024 * 1024 * 1024)
  })

  it('still requires a video, because YouTube is a video platform', () => {
    expect(video.required).toBe(true)
  })
})

describe('upload limits', () => {
  it('the two sides of the limit agree, both reading the platform rules', () => {
    const python = readFileSync(
      join(process.cwd(), 'agent-service/app/storage/firebase_storage.py'),
      'utf8'
    )
    expect(python).toMatch(/^_MAX_BYTES_VIDEO_PDF = _UPLOAD_LIMITS\["videoPdfBytes"\]$/m)
    const mirror = JSON.parse(
      readFileSync(join(process.cwd(), 'agent-service/app/mcp/platform_rules.json'), 'utf8')
    )
    expect(mirror.uploadLimits.videoPdfBytes).toBe(MAX_VIDEO_PDF_UPLOAD_BYTES)
  })

  it('reads a gigabyte cap as GB, not as 1024 MB', () => {
    expect(formatUploadCap(MAX_VIDEO_PDF_UPLOAD_BYTES)).toBe('1 GB')
    expect(formatUploadCap(10 * 1024 * 1024)).toBe('10 MB')
  })
})

describe('permalink', () => {
  const account = { accountHandle: '@chan', accountName: 'chan' } as SocialAccount

  it('uses the watch URL, which is right for a Short and for long-form', () => {
    // `/shorts/{id}` is the wrong page for a long video, and it disagreed with
    // youtube/fetcher.ts, which has always written watch?v= — so the same
    // video had two permalinks depending on which side produced it.
    expect(constructPlatformUrl('youtube', 'abc123', account)).toBe(
      'https://www.youtube.com/watch?v=abc123'
    )
  })
})

describe('readYouTubeConfig', () => {
  it('reads one account\'s settings off the post', () => {
    const config = readYouTubeConfig(
      { acc_1: { title: 'A real title', categoryId: '27' }, acc_2: { title: 'Someone else' } },
      'acc_1'
    )
    expect(config.title).toBe('A real title')
    expect(config.categoryId).toBe('27')
  })

  it('is empty rather than throwing for every shape a post might not have', () => {
    expect(readYouTubeConfig(undefined, 'acc_1')).toEqual({})
    expect(readYouTubeConfig(null, 'acc_1')).toEqual({})
    expect(readYouTubeConfig('nonsense', 'acc_1')).toEqual({})
    expect(readYouTubeConfig({}, 'acc_1')).toEqual({})
    expect(readYouTubeConfig({ acc_1: null }, 'acc_1')).toEqual({})
  })
})

describe('youtubeVideoTags', () => {
  it("uses the post's own tags over its hashtags", () => {
    expect(youtubeVideoTags({ tags: ['home battery', 'solar power'] }, ['#solar'])).toEqual(['home battery', 'solar power'])
  })

  it('falls back to the hashtags, as before, without the # and cut to 30', () => {
    expect(youtubeVideoTags({}, ['#solar', 'x'.repeat(40)])).toEqual(['solar', 'x'.repeat(30)])
    expect(youtubeVideoTags({ tags: [] }, undefined)).toEqual([])
  })
})

/**
 * Source guards. Reaching the publisher's body needs Firestore, GCS and a live
 * OAuth token, so the codebase tests this file by reading it — the same way
 * `account-attention.test.ts` does.
 */
describe('the publisher stops assuming every video is a Short', () => {
  const publisher = readFileSync(
    join(process.cwd(), 'src/lib/platforms/youtube/publisher.ts'),
    'utf8'
  )
  // The snippet and status the upload sends (#3611).
  const uploadMetadata = readFileSync(
    join(process.cwd(), 'src/lib/platforms/youtube/upload-metadata.ts'),
    'utf8'
  )

  it('tags #Shorts conditionally rather than always', () => {
    expect(publisher).toContain('const isShort =')
    expect(publisher).toContain('isShort ? ensureShortsInTitle(rawTitle)')
    expect(publisher).toContain('isShort && !normalizedTags.some(')
  })

  it('infers Shorts from length and treats an unmeasured video as not-a-Short', () => {
    // Wrongly labelling a long video a Short is worse than leaving the label
    // off a genuine one, so the fallback is false.
    const block = publisher.slice(
      publisher.indexOf('const isShort ='),
      publisher.indexOf('// Title and description are separate')
    )
    expect(block).toContain('durationSeconds !== null')
    expect(block).toMatch(/:\s*false\)/)
  })

  it('tags only a vertical or square video, never a landscape one of any length', () => {
    // A 90-second landscape tutorial went out titled "… #Shorts" (2026-11-09).
    const block = publisher.slice(
      publisher.indexOf('const isShort ='),
      publisher.indexOf('// Title and description are separate')
    )
    expect(block).toContain("orientation !== null")
    expect(block).toContain("orientation !== 'landscape'")
  })

  it('takes title, description and category from config instead of hardcoding', () => {
    expect(publisher).toContain('config.title?.trim() || postText')
    expect(publisher).toContain('config.description?.trim() || postText')
    expect(publisher).toContain("config.categoryId || '22'")
    expect(publisher).not.toMatch(/categoryId: '22'/)
  })

  it('sends the COPPA designation it never used to send', () => {
    expect(uploadMetadata).toContain('selfDeclaredMadeForKids')
  })

  it('sends the AI disclosure only when the user declared it', () => {
    expect(uploadMetadata).toContain("typeof config.containsSyntheticMedia === 'boolean'")
    expect(uploadMetadata).toContain('containsSyntheticMedia: config.containsSyntheticMedia')
    // The spoken language, when set (#2947).
    expect(uploadMetadata).toContain('defaultAudioLanguage: language')
  })

  it('forces privacy to private when a release time is set', () => {
    // publishAt on a public video is ignored by YouTube, which would publish
    // it immediately. Made unexpressible rather than validated.
    expect(uploadMetadata).toContain("const effectivePrivacy = publishAt ? 'private' : privacyStatus")
  })

  it('reads back what YouTube did instead of only taking the id', () => {
    // A rejected video used to be reported as published, with a link to a page
    // showing an error.
    expect(publisher).toContain("returnedStatus.uploadStatus === 'rejected'")
    expect(publisher).toContain('rejectionReason')
  })

  it('notices a privacy downgrade, whatever caused it', () => {
    expect(publisher).toContain('returnedStatus.privacyStatus')
    // A warning, not a throw: the video exists and the post did publish.
    const block = publisher.slice(publisher.indexOf('// The visibility safety net'))
    expect(block).toContain('console.warn')
  })
})
