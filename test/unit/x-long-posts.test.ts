/**
 * X long posts: an account with an X subscription (`subscription_type` other
 * than None) posts up to 25,000 characters; every other X account stays at
 * 280 (#2948, an AI on a Premium account refused at 280 on 2026-11-11).
 */
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: jest.fn(() => ({})), getAdminStorage: () => ({}) }))

import { FieldValue, Timestamp } from 'firebase-admin/firestore'
import {
  X_LONG_POST_REFUSAL_HOLD_MS,
  accountTextLimit,
  isXLongPostHeld,
  isXSubscriber,
  validateTextForPlatform,
} from '@/lib/platforms/common/text-validations'
import {
  readXTextLimit,
  recordXLongPostRefused,
  recordXSubscription,
  subscriptionTypeFrom,
} from '@/lib/platforms/x/subscription'
import { isXContentRefusal, isXLongPostRefused, parsePlatformError, wasRecognised } from '@/lib/platforms/common/error-parser'
import { failureKind } from '@/lib/posts/failure-kind'
import { accountCharLimitInfo, assessPost } from '@/lib/posts/post-readiness'

// The 403 X returned in prd on 2026-11-25 (#3415), as the X publisher wraps
// and the post stores it: a Premium account by its stored tier.
const X_LONG_POST_403 =
  'X API auth error (403): token may be expired or missing scopes. {"detail":"This account cannot create Posts longer than 280 characters. Shorten the text, or subscribe to X Premium to create longer Posts.","status":403}'

const LONG = 'word '.repeat(200).trim() // 999 characters

describe('the subscription tier', () => {
  it('counts every tier but None as a subscriber', () => {
    for (const tier of ['Premium', 'PremiumPlus', 'Basic', 'premium']) expect(isXSubscriber(tier)).toBe(true)
    for (const tier of ['None', '', null, undefined, 3]) expect(isXSubscriber(tier)).toBe(false)
  })

  it('reads subscription_type from a users/me body', () => {
    expect(subscriptionTypeFrom({ id: '1', subscription_type: 'Premium' })).toBe('Premium')
    expect(subscriptionTypeFrom({ id: '1' })).toBeNull()
    expect(subscriptionTypeFrom(null)).toBeNull()
  })
})

describe('the per-account limit', () => {
  it('gives an X subscriber 25,000 and leaves everyone else on the static limit', () => {
    expect(accountTextLimit('x', { xSubscriptionType: 'Premium' })).toBe(25000)
    expect(accountTextLimit('x', { xSubscriptionType: 'None' })).toBeUndefined()
    expect(accountTextLimit('x', {})).toBeUndefined()
    expect(accountTextLimit('linkedin', { xSubscriptionType: 'Premium' })).toBeUndefined()
    expect(accountTextLimit('mastodon', { maxCharacters: 1000 })).toBe(1000)
  })

  it('lets a long post through for a subscriber, weighted as X counts it', () => {
    expect(validateTextForPlatform('x', LONG).valid).toBe(false)
    expect(validateTextForPlatform('x', LONG, 25000)).toMatchObject({ valid: true, maxLength: 25000 })
    expect(validateTextForPlatform('x', 'a'.repeat(25001), 25000).valid).toBe(false)
  })
})

describe('draft and send checks', () => {
  const lookups = (limit?: number) => ({
    mediaTypes: async () => new Map(),
    mediaDurations: async () => new Map(),
    xTextLimit: jest.fn(async () => limit),
  })
  const post = { id: 'p1', workspaceId: 'ws1', platform: 'x', accountId: 'acc1', text: LONG, content: { text: LONG } }

  it('reads the account only for an X post over 280', async () => {
    const short = lookups(25000)
    await accountCharLimitInfo({ platform: 'x', accountId: 'acc1' }, 'hello', false, short)
    expect(short.xTextLimit).not.toHaveBeenCalled()
    const other = lookups(25000)
    await accountCharLimitInfo({ platform: 'linkedin', accountId: 'acc1' }, LONG.repeat(4), false, other)
    expect(other.xTextLimit).not.toHaveBeenCalled()
  })

  it('sends a long post from a subscriber and refuses it from anyone else', async () => {
    const premium = await assessPost(post, { phase: 'dispatch', lookups: lookups(25000) })
    expect(premium.refusal?.error).not.toBe('over_character_limit')
    const free = await assessPost(post, { phase: 'dispatch', lookups: lookups(undefined) })
    expect(free.refusal).toMatchObject({ error: 'over_character_limit', characterLimit: 280 })
    expect(String(free.refusal?.message)).toContain('X subscription')
  })

  it('flags the draft against the account limit', async () => {
    const draft = await assessPost(post, { phase: 'draft', lookups: lookups(25000) })
    expect(draft.chars).toMatchObject({ characterLimit: 25000 })
    expect(draft.chars.overLimit).toBeUndefined()
  })
})

describe("X's refusal of a long post (#3415)", () => {
  const getAdminDb = jest.requireMock('@/lib/firebase-admin').getAdminDb as jest.Mock
  afterEach(() => getAdminDb.mockImplementation(() => ({})))

  it('is a content fix with its own advice, never a reconnect', () => {
    expect(isXLongPostRefused(X_LONG_POST_403)).toBe(true)
    expect(isXContentRefusal(X_LONG_POST_403)).toBe(true)
    const parsed = parsePlatformError(new Error(X_LONG_POST_403), 'x')
    expect(wasRecognised(parsed)).toBe(true)
    expect(parsed.actionableAdvice).toContain('280')
    expect(parsed.actionableAdvice).toContain('thread')
    expect(parsed.actionableAdvice).toContain('X subscription')
    expect(parsed.actionableAdvice).toContain('reconnecting will not help')
    expect(parsed.actionableAdvice).not.toMatch(/token has expired|reconnect your/i)
    expect(failureKind('x', parsed)).toBe('fix')
  })

  it('outranks the stored tier for 30 days', () => {
    const now = Date.now()
    expect(isXLongPostHeld(undefined, now)).toBe(false)
    expect(isXLongPostHeld(Timestamp.fromMillis(now - 1000), now)).toBe(true)
    expect(isXLongPostHeld(new Date(now - 1000).toISOString(), now)).toBe(true)
    expect(isXLongPostHeld({ _seconds: Math.floor(now / 1000) - 60 }, now)).toBe(true)
    expect(isXLongPostHeld(Timestamp.fromMillis(now - X_LONG_POST_REFUSAL_HOLD_MS - 1000), now)).toBe(false)

    expect(accountTextLimit('x', { xSubscriptionType: 'Premium', xLongPostRefusedAt: Timestamp.now() })).toBeUndefined()
    const old = Timestamp.fromMillis(Date.now() - X_LONG_POST_REFUSAL_HOLD_MS - 1000)
    expect(accountTextLimit('x', { xSubscriptionType: 'Premium', xLongPostRefusedAt: old })).toBe(25000)
  })

  it('holds the next long post to 280 at draft and schedule time', async () => {
    const account = { xSubscriptionType: 'Premium', xLongPostRefusedAt: Timestamp.now() }
    getAdminDb.mockReturnValue({ collection: () => ({ doc: () => ({ get: async () => ({ exists: true, data: () => account }) }) }) })
    expect(await readXTextLimit('acc1')).toBeUndefined()

    const lookups = { mediaTypes: async () => new Map(), mediaDurations: async () => new Map() }
    const post = { id: 'p1', workspaceId: 'ws1', platform: 'x', accountId: 'acc1', text: LONG, content: { text: LONG } }
    const draft = await assessPost(post, { phase: 'draft', lookups })
    expect(draft.chars).toMatchObject({ characterLimit: 280, overLimit: true })
    const send = await assessPost(post, { phase: 'dispatch', lookups })
    expect(send.refusal).toMatchObject({ error: 'over_character_limit', characterLimit: 280 })
  })

  it('is marked on the account, and lifted only when the tier read changes', async () => {
    const update = jest.fn(async () => undefined)
    const doc = jest.fn(() => ({ update }))
    getAdminDb.mockReturnValue({ collection: () => ({ doc }) })

    await recordXLongPostRefused('acc1')
    expect(doc).toHaveBeenCalledWith('acc1')
    expect(update).toHaveBeenCalledWith({ xLongPostRefusedAt: expect.any(Timestamp) })

    update.mockClear()
    const mark = Timestamp.now()
    await recordXSubscription('acc1', 'Premium', 'Premium', mark)
    expect(update).not.toHaveBeenCalled()
    await recordXSubscription('acc1', 'None', 'Premium', mark)
    expect(update).toHaveBeenCalledWith({ xSubscriptionType: 'None', xLongPostRefusedAt: FieldValue.delete() })
  })
})
