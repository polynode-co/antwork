import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parsePlatformError, wasRecognised, googleQuotaKind } from '@/lib/platforms'

/**
 * Google does not signal "you are asking too often" the way anyone else here
 * does. Every other platform answers 429; Google answers **403** and puts the
 * real cause in `error.errors[].reason`.
 *
 * Before this was classified, a quota-exhausted YouTube upload satisfied the
 * generic 401/403 branch and the user was told:
 *
 *   "Authentication failed for youtube. Please reconnect your youtube account."
 *
 * That is not merely unhelpful, it is a wrong instruction. The account is
 * healthy, so a user who follows it disconnects a working channel, reconnects
 * it, and fails again identically — and the publish route treats an auth error
 * as permanent, so the post is dead either way.
 *
 * The bodies below are the real shapes the Data API returns.
 */

const DAILY_QUOTA_BODY = JSON.stringify({
  error: {
    code: 403,
    message:
      'The request cannot be completed because you have exceeded your <a href="/youtube/v3/getting-started#quota">quota</a>.',
    errors: [{ domain: 'youtube.quota', reason: 'quotaExceeded', message: 'The request cannot be completed because you have exceeded your quota.' }],
  },
})

const UPLOAD_LIMIT_BODY = JSON.stringify({
  error: {
    code: 403,
    errors: [{ domain: 'youtube.video', reason: 'uploadLimitExceeded', message: 'The user has exceeded the number of videos they may upload.' }],
  },
})

const RATE_LIMIT_BODY = JSON.stringify({
  error: {
    code: 403,
    message: 'Rate Limit Exceeded',
    errors: [{ domain: 'usageLimits', reason: 'rateLimitExceeded', message: 'Rate Limit Exceeded' }],
  },
})

// What the publisher actually throws — the raw body wrapped in its own text.
const asPublisherError = (body: string) => new Error(`YouTube API error (403): ${body}`)

describe('googleQuotaKind', () => {
  it('reads the daily allocation off the reason token', () => {
    expect(googleQuotaKind(DAILY_QUOTA_BODY)).toBe('daily')
    expect(googleQuotaKind(UPLOAD_LIMIT_BODY)).toBe('daily')
  })

  it('reads the short-term limit off the reason token', () => {
    expect(googleQuotaKind(RATE_LIMIT_BODY)).toBe('rate')
  })

  it('does not fire on an ordinary auth failure', () => {
    expect(googleQuotaKind('YouTube API error (401): invalid_grant')).toBeNull()
  })

  it('does not mistake userRateLimitExceeded for the daily ceiling', () => {
    // Matched on word boundaries, so `rateLimitExceeded` must not be found
    // inside `userRateLimitExceeded` by accident either way.
    const body = JSON.stringify({ error: { errors: [{ reason: 'userRateLimitExceeded' }] } })
    expect(googleQuotaKind(body)).toBe('rate')
  })

  it('prefers the daily ceiling when a response carries both', () => {
    // Both reasons can appear in one errors[] array. The daily one governs
    // what the user should do, so it has to win.
    const body = JSON.stringify({
      error: { errors: [{ reason: 'userRateLimitExceeded' }, { reason: 'quotaExceeded' }] },
    })
    expect(googleQuotaKind(body)).toBe('daily')
  })
})

describe('quota is never reported as an authentication problem', () => {
  it('daily quota does not tell the user to reconnect a healthy account', () => {
    const parsed = parsePlatformError(asPublisherError(DAILY_QUOTA_BODY), 'youtube')

    expect(parsed.actionableAdvice).not.toMatch(/reconnect/i)
    expect(parsed.actionableAdvice).not.toMatch(/authentication failed/i)
    expect(parsed.actionableAdvice).toMatch(/quota/i)
    // The reset time is the one fact that makes the message actionable.
    expect(parsed.actionableAdvice).toMatch(/midnight pacific/i)
    expect(wasRecognised(parsed)).toBe(true)
  })

  it("the channel's own upload limit is named as that, not as Antwork's API quota", () => {
    // A channel that had hit YouTube's upload limit was told "your daily
    // youtube API quota is used up, it resets at midnight Pacific".
    const parsed = parsePlatformError(asPublisherError(UPLOAD_LIMIT_BODY), 'youtube')

    expect(parsed.actionableAdvice).toMatch(/limits how many videos a channel can upload/i)
    expect(parsed.actionableAdvice).not.toMatch(/API quota|midnight pacific|reconnect/i)
    expect(wasRecognised(parsed)).toBe(true)
    // Still a daily wall for the route: no retry inside the backoff can outwait it.
    expect(googleQuotaKind(UPLOAD_LIMIT_BODY)).toBe('daily')
  })

  it('a short-term rate limit says it will be retried, not that auth failed', () => {
    const parsed = parsePlatformError(asPublisherError(RATE_LIMIT_BODY), 'youtube')

    expect(parsed.actionableAdvice).not.toMatch(/reconnect/i)
    expect(parsed.actionableAdvice).not.toMatch(/authentication failed/i)
    expect(wasRecognised(parsed)).toBe(true)
  })

  it('a genuinely expired token still says to reconnect', () => {
    // The guard against over-correcting: quota classification must not swallow
    // the case the auth branch exists for.
    const parsed = parsePlatformError(
      new Error('YouTube API error (401): {"error":"invalid_token","error_description":"Access token expired"}'),
      'youtube'
    )
    expect(parsed.actionableAdvice).toMatch(/reconnect/i)
  })

  it('beats the generic 429 branch, whose phrase the daily body can contain', () => {
    // "Rate Limit Exceeded" appears verbatim in Google's human-readable
    // message, and the 429 branch matches on the phrase "rate limit". If the
    // ordering regressed, a daily-quota failure would be described as a
    // temporary slowdown and the reset time would be lost.
    const parsed = parsePlatformError(
      asPublisherError(
        JSON.stringify({ error: { message: 'Rate Limit Exceeded', errors: [{ reason: 'quotaExceeded' }] } })
      ),
      'youtube'
    )
    expect(parsed.actionableAdvice).toMatch(/midnight pacific/i)
  })
})

/**
 * The two carve-outs in the publish route, guarded at source.
 *
 * A 403 satisfies `isAuthError` AND `isPermanentStatus`, independently. Fixing
 * only one leaves the bug: drop the carve-out from `isAuthError` and the user
 * is told to reconnect again; drop it from `isPermanentStatus` and a transient
 * rate limit becomes a permanent 4xx that Cloud Tasks never retries.
 *
 * Source-text because the classification lives inside a Next.js route handler
 * whose surrounding code needs Firestore, Cloud Tasks and OIDC to reach — the
 * same reason `account-attention.test.ts` reads this file rather than calling
 * into it.
 */
describe('the publish route carves quota out of both permanence tests', () => {
  const route = readFileSync(
    join(process.cwd(), 'src/app/api/posts/publish/[platform]/route.ts'),
    'utf8'
  )
  const strip = (s: string) => s.replace(/\/\/.*$/gm, '')

  const block = (from: string, to: string) =>
    strip(route.slice(route.indexOf(from), route.indexOf(to)))

  it('an auth error is not an auth error when it is really quota', () => {
    expect(route).toContain('googleQuotaKind(publishError.message)')
    expect(block('const isAuthError', 'const isSandboxTokenMismatch')).toMatch(
      /quotaKind === null/
    )
  })

  it('a transient rate limit is not treated as a permanent 4xx', () => {
    expect(block('const isPermanentStatus', 'const isInvalidToken')).toMatch(/!isQuotaRate/)
  })

  it('the daily ceiling IS permanent, and answers 400 rather than 410', () => {
    // It resets at midnight Pacific; no retry inside a 30s backoff reaches it.
    // 410 would mean "reconnect required", which is the wrong instruction.
    expect(block('const isPermanent =', 'const attempt =')).toMatch(/isQuotaDaily/)
    expect(block('let statusCode: number;', 'const unclassified')).toMatch(
      /isQuotaDaily\) \{\s*statusCode = 400/
    )
  })
})
