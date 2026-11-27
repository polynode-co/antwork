import { parsePlatformError, wasRecognised } from '@/lib/platforms'
import { isInstagramAccountRestricted } from '@/lib/platforms/common/error-parser'
import { failureKind } from '@/lib/posts/failure-kind'

/**
 * Instagram restricting the account answers 400, code 25, subcode 2207050,
 * "User access is restricted" (#3521). It fell into the generic 400 branch,
 * which blamed the post's content or media, and was classed `fix`.
 */
const RESTRICTED =
  'Instagram publish error (400): {"error":{"message":"User access is restricted","type":"OAuthException","is_transient":false,"code":25,"error_subcode":2207050,"error_user_title":"Restricted","error_user_msg":"The user is restricted."}}'

describe("Instagram's account restriction", () => {
  it('is recognised, so no $exception is filed', () => {
    const parsed = parsePlatformError(new Error(RESTRICTED), 'instagram')
    expect(wasRecognised(parsed)).toBe(true)
    expect(parsed.statusCode).toBe(400)
  })

  it('says Instagram restricted the account, the post and connection are fine, and what to do', () => {
    const { actionableAdvice } = parsePlatformError(new Error(RESTRICTED), 'instagram')
    expect(actionableAdvice).toContain('Instagram has restricted this account')
    expect(actionableAdvice).toContain('Nothing is wrong with the post')
    expect(actionableAdvice).toContain('reconnecting will not help')
    expect(actionableAdvice).toContain('Open the Instagram app')
    expect(actionableAdvice).toContain('publish again')
    expect(actionableAdvice).not.toMatch(/media files|content/i)
  })

  it('is not a content fix or a reconnect', () => {
    const parsed = parsePlatformError(new Error(RESTRICTED), 'instagram')
    expect(failureKind('instagram', parsed)).toBe('retry')
  })

  it('matches on the subcode alone and on the message alone', () => {
    expect(isInstagramAccountRestricted('Instagram publish error (400): {"error":{"code":25,"error_subcode":2207050}}')).toBe(true)
    expect(isInstagramAccountRestricted('Instagram publish error (400): {"error":{"message":"User access is restricted"}}')).toBe(true)
  })

  it("leaves the action block (2207051) and an ordinary 400 alone", () => {
    expect(isInstagramAccountRestricted('{"error":{"code":4,"error_subcode":2207051}}')).toBe(false)
    const parsed = parsePlatformError(new Error('Instagram publish error (400): {"error":{"code":100,"message":"Invalid parameter"}}'), 'instagram')
    expect(failureKind('instagram', parsed)).toBe('fix')
  })
})
