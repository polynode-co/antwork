import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parsePlatformError, wasRecognised, isTikTokUnauditedClient } from '@/lib/platforms'
import { failureKind } from '@/lib/posts/failure-kind'

/**
 * TikTok refuses a Direct Post from an unaudited client with a 403, and the
 * 403 used to read as an expired token: the post failed as `token_invalid` and
 * the user was told to reconnect a healthy account. The body below is the
 * start of a real one, as the publisher threw it.
 */
const UNAUDITED =
  'TikTok API error (403): {"error":{"code":"unaudited_client_can_only_post_to_private_accounts","message":"Please review our integration guidelines at https://developers.tiktok.com/doc/content-sharing-guidelines/"}}'

const PUBLISH = readFileSync(join(process.cwd(), 'src/app/api/posts/publish/[platform]/route.ts'), 'utf8')

describe("TikTok's unaudited-client refusal", () => {
  it('is recognised, so no $exception is filed', () => {
    const parsed = parsePlatformError(new Error(UNAUDITED), 'tiktok')
    expect(wasRecognised(parsed)).toBe(true)
    expect(parsed.statusCode).toBe(403)
  })

  it('never tells the user to reconnect', () => {
    const parsed = parsePlatformError(new Error(UNAUDITED), 'tiktok')
    expect(parsed.actionableAdvice.toLowerCase()).not.toContain('reconnect')
    expect(parsed.actionableAdvice).toContain('private')
  })

  it('shows as our side of the integration, not a reconnect', () => {
    const parsed = parsePlatformError(new Error(UNAUDITED), 'tiktok')
    expect(failureKind('tiktok', parsed)).toBe('ours')
  })

  it('still matches once the stored message is cut to 200 characters', () => {
    expect(isTikTokUnauditedClient(UNAUDITED.slice(0, 200))).toBe(true)
  })

  it('leaves an ordinary TikTok 403 on the auth path', () => {
    const parsed = parsePlatformError(new Error('TikTok API error (403): {"error":{"code":"access_token_invalid"}}'), 'tiktok')
    expect(parsed.actionableAdvice).toContain('reconnect')
    expect(failureKind('tiktok', parsed)).toBe('reconnect')
  })

  it('is kept out of the publish route\'s auth error, so it is not token_invalid', () => {
    expect(PUBLISH).toMatch(/!isTikTokRateLimit && !isTikTokUnaudited && !isInstagramBlocked && !isXCapped && quotaKind === null/)
  })
})
