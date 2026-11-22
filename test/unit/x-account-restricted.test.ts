import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parsePlatformError, wasRecognised, isXAccountRestricted, isXSpendCap } from '@/lib/platforms'
import { failureKind } from '@/lib/posts/failure-kind'

/**
 * X restricting the user's own account answers 403 (prd 2026-11-05, ten
 * failures on one account). It read as an expired token and told the user to
 * reconnect, which cannot help. The bodies are the stored messages.
 */
const FEATURE =
  'X API auth error (403): token may be expired or missing scopes. {"detail":"Your account is not permitted to access this feature.","status":403,"title":"Forbidden","type":"about:blank"}'
const ACTION =
  'X API auth error (403): token may be expired or missing scopes. {"detail":"You are not permitted to perform this action.","status":403,"title":"Forbidden","type":"about:blank"}'

const PUBLISH = readFileSync(join(process.cwd(), 'src/app/api/posts/publish/[platform]/route.ts'), 'utf8')

describe('X restricting the account', () => {
  it.each([FEATURE, ACTION])('is recognised, cleared in X, never a reconnect: %s', (message) => {
    const parsed = parsePlatformError(new Error(message), 'x')
    expect(wasRecognised(parsed)).toBe(true)
    expect(parsed.actionableAdvice).toContain('reconnecting will not help')
    expect(parsed.actionableAdvice).toContain('Open X')
    expect(failureKind('x', parsed)).toBe('retry')
    expect(failureKind('twitter', parsed)).toBe('retry')
  })

  it('still matches once the stored message is cut to 200 characters', () => {
    expect(isXAccountRestricted(FEATURE.slice(0, 200))).toBe(true)
    expect(isXAccountRestricted(ACTION.slice(0, 200))).toBe(true)
  })

  it('is not the spend cap, and the spend cap is not it', () => {
    expect(isXSpendCap(FEATURE)).toBe(false)
    expect(isXAccountRestricted('X API auth error (403): {"detail":"Your monthly spend cap has been reached."}')).toBe(false)
  })

  it('leaves an ordinary X 403 on the auth path', () => {
    const parsed = parsePlatformError(new Error('X API auth error (403): token may be expired or missing scopes.'), 'x')
    expect(isXAccountRestricted(parsed.errorMessage || '')).toBe(false)
    expect(failureKind('x', parsed)).toBe('reconnect')
  })

  it("is kept out of the publish route's auth error and reconnect, so it is not token_invalid", () => {
    expect(PUBLISH).toMatch(/quotaKind === null && !isXContent && !isXRestricted( && !isPinterestAppAccess)?;/)
    expect(PUBLISH).toMatch(/reconnectRequired = \(isInvalidToken && !isXContent && !isXRestricted\)/)
    expect(PUBLISH).toMatch(/isPreflight \|\| isXContent \|\| isXRestricted \|\|/)
  })
})
