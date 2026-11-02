import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parsePlatformError, wasRecognised, isXSpendCap } from '@/lib/platforms'
import { failureKind } from '@/lib/posts/failure-kind'

/**
 * Antwork's X app hitting its monthly spend cap answers 403. It used to read
 * as an expired token and tell the user to reconnect. The body is the stored
 * message.
 */
const CAPPED =
  'X API auth error (403): token may be expired or missing scopes. {"detail":"Your monthly spend cap has been reached.","status":403,"title":"Forbidden","type":"https://api.x.com/2/problems/spend-cap-reached"}'

const PUBLISH = readFileSync(join(process.cwd(), 'src/app/api/posts/publish/[platform]/route.ts'), 'utf8')

describe("X's monthly spend cap", () => {
  it('is recognised and is ours, never a reconnect', () => {
    const parsed = parsePlatformError(new Error(CAPPED), 'x')
    expect(wasRecognised(parsed)).toBe(true)
    expect(parsed.actionableAdvice).toContain('reconnecting will not help')
    expect(failureKind('x', parsed)).toBe('ours')
  })

  it('still matches once the stored message is cut to 200 characters', () => {
    expect(isXSpendCap(CAPPED.slice(0, 200))).toBe(true)
  })

  // The prepaid balance at zero answers 402 with "credits" wording X does not
  // document. Ours the same way.
  it('reads running out of credits as ours too', () => {
    for (const message of [
      'X API error (402): {"title":"CreditsDepleted","detail":"Your account has no credits."}',
      'X API auth error (402): payment required',
    ]) {
      expect(isXSpendCap(message)).toBe(true)
      expect(failureKind('x', parsePlatformError(new Error(message), 'x'))).toBe('ours')
    }
    expect(isXSpendCap('X API error (429): Too Many Requests')).toBe(false)
  })

  it('leaves an ordinary X 403 on the auth path', () => {
    const parsed = parsePlatformError(new Error('X API auth error (403): token may be expired or missing scopes.'), 'x')
    expect(failureKind('x', parsed)).toBe('reconnect')
  })

  it("is kept out of the publish route's auth error, so it is not token_invalid", () => {
    expect(PUBLISH).toMatch(/!isInstagramBlocked && !isXCapped && quotaKind === null/)
  })
})
