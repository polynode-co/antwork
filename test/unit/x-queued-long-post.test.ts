/**
 * An X post queued over 280 while its account read as a subscriber, then
 * held to 280 by X's refusal of another (#3492): the scheduled publish fails
 * it as a content fix before any X call, instead of sending it to X to be
 * refused there a day after the account was already held.
 */
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: jest.fn(() => ({})), getAdminStorage: () => ({}) }))
jest.mock('@/lib/platforms/x/token', () => ({ refreshXToken: jest.fn(), isXTokenExpired: () => false }))

import { Timestamp } from 'firebase-admin/firestore'
import { publishToX } from '@/lib/platforms/x/publisher'
import { isPreflightRejection, isXLongPostRefused, parsePlatformError, X_LONG_POST_FIX } from '@/lib/platforms/common/error-parser'
import { failureKind } from '@/lib/posts/failure-kind'
import type { ScheduledPost, SocialAccount } from '@/types/database'

const LONG = 'word '.repeat(80).trim() // 399 characters

const account = (extra: Partial<SocialAccount> = {}): SocialAccount =>
  ({ id: 'acc1', platform: 'x', accountId: 'x-user', accountName: 'acme', accessToken: 'tok', ...extra }) as SocialAccount

const post = (text: string, threadParts?: string[]): ScheduledPost =>
  ({
    id: 'p1',
    accountId: 'acc1',
    platform: 'x',
    content: { text },
    ...(threadParts ? { platformMetadata: { acc1: { threadParts } } } : {}),
  }) as unknown as ScheduledPost

const held = { xSubscriptionType: 'Premium', xLongPostRefusedAt: Timestamp.now() }

describe('a queued X post over the account limit (#3492)', () => {
  const fetchMock = jest.fn()
  let ids = 0
  beforeEach(() => {
    ids = 0
    fetchMock.mockReset()
    fetchMock.mockImplementation(async () => ({
      ok: true,
      status: 201,
      json: async () => ({ data: { id: `tweet-${++ids}` } }),
      text: async () => '',
    }))
    global.fetch = fetchMock as unknown as typeof fetch
    jest.spyOn(console, 'log').mockImplementation(() => {})
  })
  afterEach(() => jest.restoreAllMocks())

  it('on a held account makes no X request and fails as a fix with the 280 advice', async () => {
    const error = await publishToX(account(held), post(LONG)).catch((e: unknown) => e)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(isPreflightRejection(error)).toBe(true)

    const parsed = parsePlatformError(error as Error, 'x')
    expect(parsed.errorMessage).toBe(parsed.actionableAdvice)
    expect(parsed.actionableAdvice).toContain('399')
    expect(parsed.actionableAdvice).toContain(X_LONG_POST_FIX)
    expect(failureKind('x', parsed)).toBe('fix')
    // Our refusal, not X's: the route does not mark the account again.
    expect(isXLongPostRefused((error as Error).message)).toBe(false)
  })

  it('refuses it the same way from an account X reads as no subscriber', async () => {
    await expect(publishToX(account({ xSubscriptionType: 'None' }), post(LONG))).rejects.toThrow('X holds this account to 280')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('still publishes a post within 280 on a held account', async () => {
    await publishToX(account(held), post('Short and sweet.'))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.x.com/2/tweets')
  })

  it('still publishes a thread whose parts each fit on a held account', async () => {
    await publishToX(account(held), post('Part one.', ['Part two.', 'Part three.']))
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('still publishes a long post from a subscriber with no hold', async () => {
    await publishToX(account({ xSubscriptionType: 'Premium' }), post(LONG))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).text).toBe(LONG)
  })
})
