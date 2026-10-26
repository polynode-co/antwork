import { parsePlatformError, wasRecognised } from '@/lib/platforms'
import { failureKind } from '@/lib/posts/failure-kind'

/**
 * Two Instagram 400s that read as "your content doesn't meet Instagram's
 * requirements". Bodies are the stored messages.
 */
const CHECKPOINT =
  'Instagram API error (400): {"error":{"message":"Error validating access token: You cannot access the app till you log in to www.instagram.com and follow the instructions given.","type":"OAuthException","code":190,"error_subcode":459}}'
const ASPECT =
  'Instagram API error (400): {"error":{"message":"The aspect ratio is not supported.","type":"OAuthException","code":36003,"error_subcode":2207009}}'

describe('Instagram checkpoint', () => {
  it('says to clear it in Instagram, not to fix the content', () => {
    const parsed = parsePlatformError(new Error(CHECKPOINT), 'instagram')
    expect(wasRecognised(parsed)).toBe(true)
    expect(parsed.actionableAdvice).toContain('instagram.com')
    expect(parsed.actionableAdvice).not.toContain("doesn't meet")
    expect(failureKind('instagram', parsed)).toBe('retry')
  })

  it('still matches once the stored message is cut to 200 characters', () => {
    const parsed = parsePlatformError(new Error(CHECKPOINT.slice(0, 200)), 'instagram')
    expect(parsed.actionableAdvice).toContain('instagram.com')
  })
})

describe('Instagram aspect ratio', () => {
  it('names the accepted ratios and is a content fix', () => {
    const parsed = parsePlatformError(new Error(ASPECT), 'instagram')
    expect(wasRecognised(parsed)).toBe(true)
    expect(parsed.actionableAdvice).toContain('4:5')
    expect(failureKind('instagram', parsed)).toBe('fix')
  })
})
