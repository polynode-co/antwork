/**
 * X long posts: an account with an X subscription (`subscription_type` other
 * than None) posts up to 25,000 characters; every other X account stays at
 * 280 (#2948, an AI on a Premium account refused at 280 on 2026-11-11).
 */
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => ({}), getAdminStorage: () => ({}) }))

import {
  accountTextLimit,
  isXSubscriber,
  validateTextForPlatform,
} from '@/lib/platforms/common/text-validations'
import { subscriptionTypeFrom } from '@/lib/platforms/x/subscription'
import { accountCharLimitInfo, assessPost } from '@/lib/posts/post-readiness'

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
