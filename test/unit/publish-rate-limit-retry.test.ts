import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parsePlatformError, wasRecognised } from '@/lib/platforms'
import { failureKind } from '@/lib/posts/failure-kind'

/**
 * TikTok answered `rate_limit_exceeded` (429) to several posts one user sent
 * within seconds. The blanket "any 4xx is permanent" rule
 * marked each one failed with no retry, though the error itself says "try
 * again later". Body as thrown, log_id replaced.
 */
const TIKTOK_429 =
  'TikTok API error (429): {"data":{},"error":{"code":"rate_limit_exceeded","message":"The API rate limit exceeded. Please try again later.","log_id":"abc123"}}'

const route = readFileSync(join(process.cwd(), 'src/app/api/posts/publish/[platform]/route.ts'), 'utf8')

describe('a 429 from a platform', () => {
  it('is recognised as a rate limit with a 429 status', () => {
    const parsed = parsePlatformError(new Error(TIKTOK_429), 'tiktok')
    expect(parsed.statusCode).toBe(429)
    expect(wasRecognised(parsed)).toBe(true)
    expect(parsed.actionableAdvice.toLowerCase()).toContain('limiting requests')
  })

  it('is not permanent, so the task retries it', () => {
    expect(route).toContain("const isRetryLater = parsed.statusCode === 429 && !isTikTokRateLimit && !isPinterestLink;")
    const permanent = route.slice(route.indexOf('const isPermanentStatus ='), route.indexOf('const isInvalidToken'))
    expect(permanent).toContain('!isRetryLater')
  })

  it("keeps TikTok's daily cap permanent", () => {
    // Declared before isRetryLater reads it, and still in the permanent set.
    expect(route.indexOf('const isTikTokRateLimit =')).toBeLessThan(route.indexOf('const isRetryLater ='))
    const isPermanent = route.slice(route.indexOf('const isPermanent ='), route.indexOf('const attempt = taskRetryCount'))
    expect(isPermanent).toContain('isTikTokRateLimit')
  })
})

/**
 * Pinterest sends its spam verdict on a Pin's link as 429, which no retry can
 * change. Bodies as thrown.
 */
const PINTEREST_LINK_BLOCKED = [
  'Pinterest API error (429): {"code":9,"message":"Sorry! We blocked this link because it may lead to spam.","details":{"source_field":null}}',
  'Pinterest API error (429): {"code":9,"message":"Sorry! We blocked this link because it may redirect to spam.","details":{"source_field":null}}',
]

describe("Pinterest blocking a Pin's link (a 429)", () => {
  it.each(PINTEREST_LINK_BLOCKED)('is a fix in the post, not a rate limit: %s', (body) => {
    const parsed = parsePlatformError(new Error(body), 'pinterest')
    expect(parsed.statusCode).toBe(429)
    expect(wasRecognised(parsed)).toBe(true)
    expect(parsed.actionableAdvice).toContain('blocked this Pin')
    expect(parsed.actionableAdvice.toLowerCase()).not.toContain('limiting requests')
    expect(failureKind('pinterest', parsed)).toBe('fix')
  })

  it('is permanent, so the task does not retry it', () => {
    expect(route.indexOf('const isPinterestLink =')).toBeLessThan(route.indexOf('const isRetryLater ='))
    const isPermanent = route.slice(route.indexOf('const isPermanent ='), route.indexOf('const attempt = taskRetryCount'))
    expect(isPermanent).toContain('isPinterestLink')
  })

  it('leaves an ordinary Pinterest 429 retryable', () => {
    const parsed = parsePlatformError(new Error('Pinterest API error (429): {"code":8,"message":"Rate limit exceeded"}'), 'pinterest')
    expect(parsed.actionableAdvice.toLowerCase()).toContain('limiting requests')
    expect(failureKind('pinterest', parsed)).toBe('wait')
  })
})
