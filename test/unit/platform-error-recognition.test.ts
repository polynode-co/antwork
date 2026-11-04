import { parsePlatformError, wasRecognised, UNRECOGNISED_ADVICE, PreflightRejectionError } from '@/lib/platforms'

/**
 * `wasRecognised` decides which publish failures reach Error Tracking.
 *
 * The rule is deliberately narrow: a failure this parser understands is a
 * real-world outcome that needs the `post_publish_failed` dashboard, and a
 * failure it does not understand is the one worth a stack trace — because its
 * fix is a new branch in `error-parser.ts` or a bug in the publisher.
 *
 * If this ever inverts, the issue list fills with expired tokens and rate
 * limits, which is the "bury the real defects" failure mode the whole
 * error-capture effort exists to avoid.
 */

describe('wasRecognised', () => {
  const recognised: Array<[string, string, string]> = [
    ['expired token', 'linkedin', 'Invalid token (401)'],
    ['rate limit', 'x', 'Rate limit exceeded (429)'],
    ['platform outage', 'threads', 'Internal server error (503)'],
    ['network blip', 'instagram', 'fetch failed ECONNRESET'],
    ['missing resource', 'pinterest', 'Board not found (404)'],
    ['duplicate content', 'x', 'duplicate content detected'],
    ['TikTok internal processing error', 'tiktok', 'TikTok upload failed: internal'],
    ['TikTok frame rate check', 'tiktok', 'TikTok upload failed: frame_rate_check_failed'],
    ['TikTok resolution check', 'tiktok', 'TikTok upload failed: picture_size_check_failed'],
    ['TikTok duration check', 'tiktok', 'TikTok upload failed: duration_check_failed'],
    ['TikTok file format check', 'tiktok', 'TikTok upload failed: file_format_check_failed'],
  ]

  it.each(recognised)('%s is recognised and stays a product event', (_label, platform, message) => {
    const parsed = parsePlatformError(new Error(message), platform)
    expect(wasRecognised(parsed)).toBe(true)
    expect(parsed.actionableAdvice).not.toBe(UNRECOGNISED_ADVICE)
  })

  it('an unmapped platform complaint is NOT recognised', () => {
    // The shape worth filing: the platform refused and we have no branch for it.
    const parsed = parsePlatformError(
      new Error('Unprocessable entity: field "carousel_items" is malformed'),
      'linkedin'
    )
    expect(wasRecognised(parsed)).toBe(false)
    expect(parsed.actionableAdvice).toBe(UNRECOGNISED_ADVICE)
  })

  it('another TikTok fail_reason stays unrecognised', () => {
    // `internal` and the video checks have branches; a reason we have none for is
    // still the shape worth filing.
    const parsed = parsePlatformError(new Error('TikTok upload failed: internal_frobnicate'), 'tiktok')
    expect(wasRecognised(parsed)).toBe(false)
  })

  it('our own pre-flight refusal is recognised, not an unclassified defect', () => {
    // A video-too-long refusal from checkVideoDuration. It never reached the
    // platform, so the parser must not file it as an unknown platform failure —
    // and the trim advice IS the message.
    const message =
      'This video is 3m 5s long and YouTube Shorts accepts up to 3m 0s. Trim it before publishing.'
    const parsed = parsePlatformError(new PreflightRejectionError(message), 'youtube')
    expect(wasRecognised(parsed)).toBe(true)
    expect(parsed.actionableAdvice).toBe(message)
  })

  it('reads the parser output rather than re-deriving the branches', () => {
    // Guards the coupling: if a branch stops setting advice, this catches it
    // instead of the two definitions drifting apart silently.
    const parsed = parsePlatformError(new Error('anything at all'), 'tiktok')
    expect(wasRecognised(parsed)).toBe(parsed.actionableAdvice !== UNRECOGNISED_ADVICE)
  })
})
