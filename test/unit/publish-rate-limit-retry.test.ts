import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isPinterestLinkBlocked, parsePlatformError, wasRecognised } from '@/lib/platforms'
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
    expect(route).toContain("const isRetryLater = parsed.statusCode === 429 && !isTikTokRateLimit && !isPinterestLink && !isLinkedInShareCap;")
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

  it("treats a site that doesn't allow Pins (400, code 1) as a refused link, in plain words (#3210)", () => {
    const body = 'Pinterest API error (400): {"code":1,"message":"Sorry! This site doesn\'t allow you to save Pins."}'
    const parsed = parsePlatformError(new Error(body), 'pinterest')
    expect(wasRecognised(parsed)).toBe(true)
    expect(parsed.actionableAdvice).toContain("doesn't allow Pins that link to this site")
    expect(parsed.actionableAdvice).not.toContain('{')
    expect(failureKind('pinterest', parsed)).toBe('fix')
    // The publisher's `isPinterestLink` holds the link, so the draft and schedule guard refuses it next time.
    expect(isPinterestLinkBlocked(body)).toBe(true)
    expect(route.slice(route.indexOf('if (isPinterestLink) {'))).toMatch(/^if \(isPinterestLink\) \{\s+const link = pinLink[^\n]*\n\s+if \(link\) await recordBlockedLink/)
  })

  it('leaves an ordinary Pinterest 429 retryable', () => {
    const parsed = parsePlatformError(new Error('Pinterest API error (429): {"code":8,"message":"Rate limit exceeded"}'), 'pinterest')
    expect(parsed.actionableAdvice.toLowerCase()).toContain('limiting requests')
    expect(failureKind('pinterest', parsed)).toBe('wait')
  })
})

/**
 * LinkedIn's share limit for unverified members, sent as 429 (prd 2026-11-25:
 * three posts on one account retried 14 times in 16 minutes, #3309). A daily
 * allowance on the member, so a retry minutes later fails the same way.
 * Body as the publisher throws it.
 */
const LINKEDIN_SHARE_LIMIT =
  'LinkedIn API error (429): UGC action was blocked because a share limit has been reached for unverified members'

describe("LinkedIn's share limit for unverified members (a 429)", () => {
  it('names the limit instead of a short rate limit', () => {
    const parsed = parsePlatformError(new Error(LINKEDIN_SHARE_LIMIT), 'linkedin')
    expect(parsed.statusCode).toBe(429)
    expect(wasRecognised(parsed)).toBe(true)
    expect(parsed.actionableAdvice).toContain('limits how many posts a member without a verified profile can share in a day')
    expect(parsed.actionableAdvice).toContain('Reschedule this post for tomorrow')
    expect(parsed.actionableAdvice.toLowerCase()).not.toContain('limiting requests')
    expect(parsed.actionableAdvice).not.toContain('—')
    expect(failureKind('linkedin', parsed)).toBe('wait')
  })

  it('is permanent, so the task does not retry it on the short schedule', () => {
    expect(route).toContain("const isLinkedInShareCap = platform === 'linkedin' && isLinkedInShareLimit(publishError.message);")
    expect(route.indexOf('const isLinkedInShareCap =')).toBeLessThan(route.indexOf('const isRetryLater ='))
    const isPermanent = route.slice(route.indexOf('const isPermanent ='), route.indexOf('const attempt = taskRetryCount'))
    expect(isPermanent).toContain('isLinkedInShareCap')
  })

  it('leaves an ordinary LinkedIn 429 retryable', () => {
    const parsed = parsePlatformError(new Error('LinkedIn API error (429): Too Many Requests'), 'linkedin')
    expect(parsed.actionableAdvice.toLowerCase()).toContain('limiting requests')
  })
})
