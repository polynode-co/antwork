import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parsePlatformError, wasRecognised, isInstagramActionBlocked } from '@/lib/platforms'
import { failureKind } from '@/lib/posts/failure-kind'

/**
 * Instagram blocking an action on the account answers 403, code 4, subcode
 * 2207051. It read as an auth failure: the post failed as `token_invalid` and
 * the user was told to reconnect a healthy account (prd 2026-10-24). The body
 * is the start of the real one, as the publisher threw it.
 */
const BLOCKED =
  'Instagram publish error (403): {"error":{"message":"Application request limit reached","type":"OAuthException","is_transient":false,"code":4,"error_subcode":2207051,"error_user_title":"actie is geblokkeerd","error_user_msg":"Bepaalde activiteit is beperkt ter bescherming van onze community."}}'

const PUBLISH = readFileSync(join(process.cwd(), 'src/app/api/posts/publish/[platform]/route.ts'), 'utf8')

describe("Instagram's action block", () => {
  it('is recognised, so no $exception is filed', () => {
    const parsed = parsePlatformError(new Error(BLOCKED), 'instagram')
    expect(wasRecognised(parsed)).toBe(true)
    expect(parsed.statusCode).toBe(403)
  })

  it('never tells the user to reconnect, and says to wait', () => {
    const parsed = parsePlatformError(new Error(BLOCKED), 'instagram')
    expect(parsed.actionableAdvice).toContain('reconnecting will not help')
    expect(failureKind('instagram', parsed)).toBe('wait')
  })

  it('still matches once the stored message is cut to 200 characters', () => {
    expect(isInstagramActionBlocked(BLOCKED.slice(0, 200))).toBe(true)
  })

  it('leaves an ordinary Instagram 403 on the auth path', () => {
    const parsed = parsePlatformError(new Error('Instagram publish error (403): {"error":{"code":190,"message":"Invalid OAuth access token"}}'), 'instagram')
    expect(failureKind('instagram', parsed)).toBe('reconnect')
  })

  it("is kept out of the publish route's auth error, so it is not token_invalid", () => {
    expect(PUBLISH).toMatch(/!isTikTokUnaudited && !isInstagramBlocked && !isXCapped && quotaKind === null/)
  })
})
