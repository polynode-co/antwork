import fs from 'node:fs'
import path from 'node:path'
import { parsePlatformError, wasRecognised } from '@/lib/platforms'
import { isMetaSessionExpired, metaExpiredSessionPlatform } from '@/lib/platforms/common/error-parser'
import { failureKind } from '@/lib/posts/failure-kind'

/**
 * Meta's expired session is a 400 whose message need not say "invalid" (#3135).
 *
 * On 2026-11-20 two scheduled Facebook video posts failed on an expired
 * session and were recorded `platform_rejected`: no reconnect prompt, and the
 * account stayed `healthy`. The same Facebook message on a photo upload the
 * day before was `token_invalid`.
 *
 * The route's catch is inline over a dozen dependencies, so its part is pinned
 * by source, the way publish-dead-token does.
 */

// The stored message of the video path: the publisher's wrapper, the upload
// step's `start:` prefix, then Facebook's body.
const FACEBOOK_VIDEO_EXPIRED =
  'Facebook publish aborted — all 1 attached media file(s) failed to upload: Facebook video upload failed (400): start: {"error":{"message":"Error validating access token: Session has expired on Thursday, 19-Nov-26 22:00:00 PST. The current time is Friday, 20-Nov-26 06:00:00 PST.","type":"OAuthException","code":190,"error_subcode":463}}'
const INSTAGRAM_CHECKPOINT =
  'Instagram API error (400): {"error":{"message":"Error validating access token: You cannot access the app till you log in to www.instagram.com and follow the instructions given.","type":"OAuthException","code":190,"error_subcode":459}}'

const PUBLISH = fs.readFileSync(path.join(process.cwd(), 'src/app/api/posts/publish/[platform]/route.ts'), 'utf8')

describe("Meta's expired session", () => {
  it('is what the old test missed: a token message without the word "invalid"', () => {
    const m = FACEBOOK_VIDEO_EXPIRED.toLowerCase()
    expect(m.includes('invalid')).toBe(false)
    expect(isMetaSessionExpired(FACEBOOK_VIDEO_EXPIRED)).toBe(true)
  })

  it('tells the user to reconnect Facebook, not to fix the video', () => {
    const parsed = parsePlatformError(new Error(FACEBOOK_VIDEO_EXPIRED), 'facebook')
    expect(parsed.statusCode).toBe(400)
    expect(wasRecognised(parsed)).toBe(true)
    expect(parsed.actionableAdvice).toContain('Reconnect Facebook in Settings > Social Connections')
    expect(parsed.actionableAdvice).not.toContain("doesn't meet")
    expect(failureKind('facebook', parsed)).toBe('reconnect')
  })

  it('still matches once the stored message is cut to 200 characters', () => {
    const parsed = parsePlatformError(new Error(FACEBOOK_VIDEO_EXPIRED.slice(0, 200)), 'facebook')
    expect(parsed.actionableAdvice).toContain('Reconnect Facebook')
  })

  it('names Instagram and Threads on their own sessions, and no other platform', () => {
    const body = '(400): {"error":{"message":"Error validating access token: The user has not authorized application 123.","type":"OAuthException","code":190}}'
    expect(metaExpiredSessionPlatform('instagram', body)).toBe('Instagram')
    expect(metaExpiredSessionPlatform('threads', body)).toBe('Threads')
    expect(metaExpiredSessionPlatform('linkedin', body)).toBeNull()
    expect(metaExpiredSessionPlatform('facebook', 'Facebook API error (400): {"error":{"message":"Invalid parameter"}}')).toBeNull()
  })

  it("leaves Instagram's checkpoint, which opens with the same words, to its own handling", () => {
    expect(isMetaSessionExpired(INSTAGRAM_CHECKPOINT)).toBe(false)
    expect(metaExpiredSessionPlatform('instagram', INSTAGRAM_CHECKPOINT)).toBeNull()
    const parsed = parsePlatformError(new Error(INSTAGRAM_CHECKPOINT), 'instagram')
    expect(parsed.actionableAdvice).toContain('instagram.com')
    expect(parsed.actionableAdvice).not.toContain('Reconnect')
    expect(failureKind('instagram', parsed)).toBe('retry')
  })

  it('counts as an invalid token in the publish route, so it is token_invalid and the account is flagged', () => {
    expect(PUBLISH).toMatch(
      /const isInvalidToken =\s*\(errMsgLower\.includes\('invalid'\)[^;]*\|\|\s*metaExpiredSessionPlatform\(platform, publishError\.message\) !== null;/
    )
    // What `isInvalidToken` leads to: the reason, and the flag on the account.
    expect(PUBLISH).toMatch(/const reconnectRequired = \(isInvalidToken && !isXContent && !isXRestricted\)/)
    expect(PUBLISH).toMatch(/reconnectRequired \? 'token_invalid' : 'platform_rejected'/)
    expect(PUBLISH).toMatch(/if \(isInvalidToken \|\| \(parsed\.statusCode === 401 && !isPinterestAppAccess\) \|\| isFacebookPermission\) \{/)
  })
})
