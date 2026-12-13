/**
 * TikTok's creator_info answering `spam_risk_user_banned_from_posting`: TikTok
 * is holding the account back from posting.
 *
 * The publisher throws `TikTokCreatorInfoError` with a message for the user and
 * TikTok's code beside it. The parser puts the code in the stored detail, so the
 * refusal is recognised (no `publish.unclassified`), gets its own advice, and
 * the route's `spam_risk` rule fails the post on the first attempt instead of
 * answering 500 for every Cloud Tasks retry.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parsePlatformError, wasRecognised } from '@/lib/platforms'
import { TIKTOK_POSTING_BLOCKED_ADVICE, isTikTokApiRateLimit, isTikTokPostingBlocked } from '@/lib/platforms/common/error-parser'
import { TikTokCreatorInfoError, fetchTikTokCreatorInfo } from '@/lib/platforms/tiktok/creator-info'
import { failureKind } from '@/lib/posts/failure-kind'
import type { SocialAccount } from '@/types/database'

const ROUTE = readFileSync(join(process.cwd(), 'src/app/api/posts/publish/[platform]/route.ts'), 'utf8')
const account = { id: 'acc1', accountName: 'cafe', accessToken: 'tok' } as unknown as SocialAccount
const realFetch = global.fetch
afterEach(() => {
  global.fetch = realFetch
})

async function creatorInfoRefusal(code: string): Promise<TikTokCreatorInfoError> {
  global.fetch = jest.fn(async () => ({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ data: {}, error: { code, message: '', log_id: 'x' } }),
  })) as unknown as typeof fetch
  try {
    await fetchTikTokCreatorInfo(account)
  } catch (error) {
    return error as TikTokCreatorInfoError
  }
  throw new Error('creator_info did not refuse')
}

describe("TikTok's hold on an account", () => {
  it('keeps the user-facing message and carries TikTok\'s code apart', async () => {
    const error = await creatorInfoRefusal('spam_risk_user_banned_from_posting')
    expect(error).toBeInstanceOf(TikTokCreatorInfoError)
    expect(error.kind).toBe('blocked')
    expect(error.tiktokCode).toBe('spam_risk_user_banned_from_posting')
    expect(error.message).toBe('TikTok is not letting this account post right now. Try again later.')
  })

  it('is recognised, with its own advice, never a reconnect', async () => {
    const parsed = parsePlatformError(await creatorInfoRefusal('spam_risk_user_banned_from_posting'), 'tiktok')
    expect(wasRecognised(parsed)).toBe(true)
    expect(isTikTokPostingBlocked(parsed.errorMessage)).toBe(true)
    expect(parsed.actionableAdvice).toBe(TIKTOK_POSTING_BLOCKED_ADVICE)
    expect(parsed.actionableAdvice.toLowerCase()).not.toContain('reconnect')
    expect(parsed.statusCode).toBeUndefined()
  })

  it('asks the owner to wait, not to fix the post', async () => {
    const parsed = parsePlatformError(await creatorInfoRefusal('spam_risk_user_banned_from_posting'), 'tiktok')
    expect(failureKind('tiktok', parsed)).toBe('wait')
  })

  it('is final in the route: the spam_risk rule makes it permanent, never the retried per-minute limit', async () => {
    const parsed = parsePlatformError(await creatorInfoRefusal('spam_risk_user_banned_from_posting'), 'tiktok')
    expect(parsed.errorMessage.toLowerCase()).toContain('spam_risk')
    expect(isTikTokApiRateLimit(parsed.errorMessage)).toBe(false)
    expect(ROUTE).toMatch(/const isTikTokRateLimit = platform === 'tiktok' &&\s*\(errMsgLower\.includes\('spam_risk'\)/)
    expect(ROUTE).toMatch(/const isPermanent =[\s\S]*?isTikTokRateLimit/)
  })

  it('leaves the daily cap recognised as the daily cap', async () => {
    const parsed = parsePlatformError(await creatorInfoRefusal('spam_risk_too_many_posts'), 'tiktok')
    expect(wasRecognised(parsed)).toBe(true)
    expect(isTikTokPostingBlocked(parsed.errorMessage)).toBe(false)
    expect(parsed.actionableAdvice).toContain('limit on how many posts')
    expect(failureKind('tiktok', parsed)).toBe('wait')
  })

  it('changes nothing for a creator_info refusal without a code it translates', async () => {
    const error = await creatorInfoRefusal('internal_error')
    expect(error.tiktokCode).toBeUndefined()
    expect(parsePlatformError(error, 'tiktok').errorMessage).toBe(error.message)
  })
})
