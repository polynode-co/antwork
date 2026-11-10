import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parsePlatformError, wasRecognised } from '@/lib/platforms'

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
    expect(route).toContain("const isRetryLater = parsed.statusCode === 429 && !isTikTokRateLimit;")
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
