import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isTikTokApiRateLimit, parsePlatformError, wasRecognised } from '@/lib/platforms'
import { failureKind } from '@/lib/posts/failure-kind'

/**
 * TikTok's per-minute API limit is retried; its day cap is not. Several TikToks
 * published at once can each get this 429 on the first try; they used to be
 * marked failed for good, though a minute later they would have gone.
 */
const PER_MINUTE =
  'TikTok API error (429): {"data":{},"error":{"code":"rate_limit_exceeded","message":"The API rate limit exceeded. Please try again later.","log_id":"abc123"}}'
const DAY_CAP =
  'TikTok API error (403): {"error":{"code":"spam_risk_too_many_posts","message":"The user has reached the daily post cap."}}'

const PUBLISH = readFileSync(join(process.cwd(), 'src/app/api/posts/publish/[platform]/route.ts'), 'utf8')

describe("TikTok's per-minute rate limit", () => {
  it('is told apart from the daily posting cap', () => {
    expect(isTikTokApiRateLimit(PER_MINUTE)).toBe(true)
    expect(isTikTokApiRateLimit(DAY_CAP)).toBe(false)
    expect(isTikTokApiRateLimit('TikTok API error (400): {"error":{"code":"invalid_params"}}')).toBe(false)
  })

  it('stays a recognised wait, so no $exception and the right final advice', () => {
    const parsed = parsePlatformError(new Error(PER_MINUTE), 'tiktok')
    expect(wasRecognised(parsed)).toBe(true)
    expect(failureKind('tiktok', parsed)).toBe('wait')
  })

  it('is kept out of the permanent 4xx in the publish route, so Cloud Tasks retries it', () => {
    const permanent = PUBLISH.slice(PUBLISH.indexOf('const isPermanentStatus ='), PUBLISH.indexOf('const isInvalidToken'))
    expect(permanent).toContain("!(platform === 'tiktok' && isTikTokApiRateLimit(publishError.message))")
  })
})
