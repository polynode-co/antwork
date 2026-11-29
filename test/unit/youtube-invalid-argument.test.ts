import { parsePlatformError, wasRecognised, googleQuotaKind } from '@/lib/platforms'
import { isYouTubeUploadLimit } from '@/lib/platforms/common/error-parser'
import { googleErrorEventFields, googleErrorFields, googleErrorSummary } from '@/lib/platforms/common/google-error'
import { ResumableUploadError } from '@/lib/platforms/youtube/resumable-upload'
import { buildYouTubeUploadMetadata, fitYouTubeTags } from '@/lib/platforms/youtube/upload-metadata'
import { truncateUtf8Bytes } from '@/lib/platforms/common/truncate'
import { PreflightRejectionError } from '@/lib/platforms/common/error-parser'

/**
 * YouTube refused an upload with 400 "Request contains an invalid argument."
 * and the post kept 200 characters of the pretty-printed body, the event 160:
 * `"domain": "yout`, and nothing that named the field (#3611). The body is now
 * summarised with the refused field first, and the advice names it.
 */

// The shape Google answers with, pretty-printed as it arrives.
const body = (errors: Record<string, string>[], message = 'Request contains an invalid argument.') =>
  JSON.stringify({ error: { code: 400, message, errors, status: 'INVALID_ARGUMENT' } }, null, 2)

const INVALID_TITLE = body(
  [{ domain: 'youtube.video', reason: 'invalidTitle', location: 'snippet.title', locationType: 'other', message: 'The request metadata specifies an invalid or empty video title.' }],
  'The request metadata specifies an invalid or empty video title.',
)
const INVALID_ARGUMENT = body([{ domain: 'youtube.video', reason: 'invalidArgument', message: 'Request contains an invalid argument.' }])

const publisherError = (raw: string) => new Error(`YouTube API error (400): ${googleErrorSummary(raw)}`)

describe('a YouTube 400 keeps what was refused', () => {
  it('summarises the body with reason, location and domain first', () => {
    const message = publisherError(INVALID_TITLE).message
    expect(message).toBe(
      'YouTube API error (400): [google reason=invalidTitle; location=snippet.title; domain=youtube.video; status=INVALID_ARGUMENT] ' +
        'The request metadata specifies an invalid or empty video title.',
    )
  })

  it('keeps them on the post error and on the event', () => {
    const parsed = parsePlatformError(publisherError(INVALID_TITLE), 'youtube')
    expect(parsed.statusCode).toBe(400)
    expect(parsed.errorMessage).toContain('reason=invalidTitle; location=snippet.title')
    expect(googleErrorFields(parsed.errorMessage!)).toMatchObject({ reason: 'invalidTitle', location: 'snippet.title', domain: 'youtube.video' })
    expect(googleErrorEventFields(publisherError(INVALID_TITLE).message)).toEqual({
      platform_error_reason: 'invalidTitle',
      platform_error_location: 'snippet.title',
      platform_error_domain: 'youtube.video',
    })
  })

  it('names the field in the advice when YouTube says which', () => {
    const parsed = parsePlatformError(publisherError(INVALID_TITLE), 'youtube')
    expect(wasRecognised(parsed)).toBe(true)
    expect(parsed.actionableAdvice).toContain("refused the video's title (invalidTitle)")
    expect(parsed.actionableAdvice).toContain('at most 100 characters, without < or >')
  })

  it('says what to check when YouTube names no field', () => {
    const parsed = parsePlatformError(publisherError(INVALID_ARGUMENT), 'youtube')
    expect(parsed.actionableAdvice).toContain('Request contains an invalid argument.')
    expect(parsed.actionableAdvice).toContain('reason invalidArgument')
    expect(parsed.actionableAdvice).toContain('title (at most 100 characters), description, tags, category and spoken language')
    expect(parsed.actionableAdvice).not.toMatch(/media files/)
  })

  it('reads an older message that still carries the raw body', () => {
    const parsed = parsePlatformError(new Error(`YouTube API error (400): ${INVALID_TITLE}`), 'youtube')
    expect(parsed.actionableAdvice).toContain("refused the video's title")
  })

  it('summarises a chunk refusal from the whole body', () => {
    const err = new ResumableUploadError(400, INVALID_ARGUMENT + ' '.repeat(600))
    expect(err.message).toContain('[google reason=invalidArgument; domain=youtube.video')
    expect(err.body.length).toBe(500)
  })

  it('keeps the quota and upload-limit signals', () => {
    const limit = JSON.stringify({ error: { code: 400, message: 'The user has exceeded the number of videos they may upload.', errors: [{ domain: 'youtube.video', reason: 'uploadLimitExceeded' }] } })
    expect(isYouTubeUploadLimit(googleErrorSummary(limit))).toBe(true)
    const quota = JSON.stringify({ error: { code: 403, errors: [{ domain: 'youtube.quota', reason: 'quotaExceeded' }] } })
    expect(googleQuotaKind(googleErrorSummary(quota))).toBe('daily')
  })

  it('leaves a body that is not Google JSON as it was', () => {
    expect(googleErrorSummary('Bad Gateway')).toBe('Bad Gateway')
    expect(googleErrorFields('YouTube API error (502): Bad Gateway')).toBeNull()
  })
})

describe('the upload metadata is held to YouTube limits before the send', () => {
  const base = { title: 'A title', description: 'A description', tags: [], categoryId: '22', config: {} }

  it('replaces < and > in the title and description', () => {
    const { metadata, adjusted } = buildYouTubeUploadMetadata({ ...base, title: 'Me <3 you', description: 'Credit: <Some Name>' })
    expect(metadata.snippet.title).toBe('Me ‹3 you')
    expect(metadata.snippet.description).toBe('Credit: ‹Some Name›')
    expect(adjusted).toEqual(['title', 'description'])
  })

  it('cuts the description at 5000 bytes, not characters', () => {
    const { metadata } = buildYouTubeUploadMetadata({ ...base, description: 'é'.repeat(4000) })
    expect(new TextEncoder().encode(metadata.snippet.description as string).length).toBe(5000)
    expect(truncateUtf8Bytes('ab😀', 5)).toBe('ab')
  })

  it('fits tags made from hashtags into 500 characters', () => {
    const tags = Array.from({ length: 40 }, (_, i) => `hashtagnumber${i}`)
    const fitted = fitYouTubeTags(tags)
    expect(fitted.join(',').length).toBeLessThanOrEqual(500)
    expect(fitted[0]).toBe('hashtagnumber0')
    expect(fitYouTubeTags(['<b>', 'ok'])).toEqual(['b', 'ok'])
  })

  it('sends kids and synthetic-media flags only as booleans', () => {
    const { metadata } = buildYouTubeUploadMetadata({ ...base, config: { madeForKids: 'false' as unknown as boolean, containsSyntheticMedia: true } })
    expect(metadata.status).toEqual({ privacyStatus: 'public', containsSyntheticMedia: true })
  })

  it('does not send a release time that has passed or does not parse', () => {
    const now = new Date('2026-11-29T10:00:00Z')
    const past = buildYouTubeUploadMetadata({ ...base, now, config: { publishAt: '2026-11-28T10:00:00Z', privacyStatus: 'unlisted' } })
    expect(past.metadata.status).toEqual({ privacyStatus: 'unlisted' })
    expect(past.adjusted).toContain('publishAt')
    expect(buildYouTubeUploadMetadata({ ...base, now, config: { publishAt: 'tomorrow' } }).publishAt).toBeNull()
    const future = buildYouTubeUploadMetadata({ ...base, now, config: { publishAt: '2026-12-01T10:00:00Z' } })
    expect(future.metadata.status).toEqual({ privacyStatus: 'private', publishAt: '2026-12-01T10:00:00.000Z' })
  })

  it('refuses an unusable visibility or spoken language, naming it', () => {
    expect(() => buildYouTubeUploadMetadata({ ...base, config: { privacyStatus: 'friends' } })).toThrow(PreflightRejectionError)
    expect(() => buildYouTubeUploadMetadata({ ...base, config: { privacyStatus: 'friends' } })).toThrow(/visibility "friends"/)
    expect(() => buildYouTubeUploadMetadata({ ...base, config: { defaultAudioLanguage: 'English (US)' } })).toThrow(/spoken language "English \(US\)"/)
    expect(buildYouTubeUploadMetadata({ ...base, config: { defaultAudioLanguage: ' pt-BR ' } }).metadata.snippet.defaultAudioLanguage).toBe('pt-BR')
  })
})
