/**
 * AppSumo codes (#2878): Antwork makes the codes AppSumo sells, a buyer
 * redeems them on /appsumo, and AppSumo's list of refunded codes takes them
 * back. Only each code's SHA-256 is stored (`appsumo_codes/<id>`), so the
 * database never holds a code anyone could redeem.
 *
 * Codes stack on the account that redeems them: one is Pro, two Business,
 * three Scale. A refund drops the account one tier, or to Free from the last
 * one, keeping every workspace, post and account (above the plan's limit an
 * account is paused, not removed).
 */
import { Timestamp } from 'firebase-admin/firestore'
import { PartnerFirestore } from '../utils/partner-firestore'

let db: PartnerFirestore
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => db }))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))
jest.mock('@/lib/billing/pro-subscription', () => ({ enforcePlanAccountLimit: jest.fn(async () => ({ paused: 0, restored: 0 })) }))

import { captureServer } from '@/lib/server-analytics'
import { enforcePlanAccountLimit } from '@/lib/billing/pro-subscription'
import { PLANS, resolvePlanEntitlements } from '@/lib/billing/entitlements'
import {
  APPSUMO_CODES,
  appsumoCodeId,
  appsumoRedemptionEnabled,
  generateAppsumoCode,
  normalizeAppsumoCode,
} from '@/lib/billing/appsumo-codes'
import { AppsumoRedeemError, createAppsumoCodes, redeemAppsumoCode, refundAppsumoCodes } from '@/lib/billing/appsumo'

const capture = captureServer as jest.Mock
const enforce = enforcePlanAccountLimit as jest.Mock
const NOW = Date.parse('2027-01-20T12:00:00Z')
const DAY = 86_400_000
const BUYER = 'BuyerUid0123456789abcdef'
const OTHER = 'OtherUid0123456789abcdef'

beforeEach(() => {
  db = new PartnerFirestore()
  capture.mockClear()
  enforce.mockClear()
  // Signed up a day ago: the plans model, inside the signup trial.
  db.seed('users', BUYER, { billingModel: 'plans', email: 'buyer@example.com', proTrialEndsAt: Timestamp.fromMillis(NOW + 6 * DAY) }, NOW - DAY)
  db.seed('users', OTHER, { billingModel: 'plans', email: 'other@example.com' }, NOW - DAY)
})

const user = (uid = BUYER) => db.read('users', uid) as Record<string, unknown>
const tierOf = (uid = BUYER) => resolvePlanEntitlements(user(uid), NOW).tier

async function stock(n: number): Promise<string[]> {
  return createAppsumoCodes(n, 'test-batch', NOW)
}

async function refusal(promise: Promise<unknown>): Promise<string> {
  try {
    await promise
  } catch (error) {
    if (error instanceof AppsumoRedeemError) return error.reason
    throw error
  }
  throw new Error('expected a refusal')
}

describe('code format', () => {
  it('is AW and four groups of four unambiguous characters', () => {
    for (let i = 0; i < 50; i++) expect(generateAppsumoCode()).toMatch(/^AW-[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){3}$/)
  })

  it('never repeats', () => {
    const codes = new Set(Array.from({ length: 5000 }, () => generateAppsumoCode()))
    expect(codes.size).toBe(5000)
  })

  it('reads a code however it was typed or pasted', () => {
    const code = 'AW-7K3M-Q9ZD-4HXP-2B8N'
    for (const typed of ['aw-7k3m-q9zd-4hxp-2b8n', ' AW 7K3M Q9ZD 4HXP 2B8N ', 'AW7K3MQ9ZD4HXP2B8N', '7K3M-Q9ZD-4HXP-2B8N', 'AW–7K3M–Q9ZD–4HXP–2B8N']) {
      expect(normalizeAppsumoCode(typed)).toBe(code)
    }
    // O for zero, I or L for one: the characters the alphabet leaves out.
    expect(normalizeAppsumoCode('AW-0000-1111-0000-1111')).toBe(normalizeAppsumoCode('aw-oooo-ilil-OOOO-IIII'))
  })

  it('refuses anything that cannot be a code', () => {
    for (const bad of ['', 'AW-7K3M', 'AW-7K3M-Q9ZD-4HXP-2B8N-1234', 'AW-7K3M-Q9ZD-4HXP-2B8U', 'not a code at all', 42, null, undefined]) {
      expect(normalizeAppsumoCode(bad)).toBeNull()
    }
  })

  it('is stored by a hash that is the same however it was typed', () => {
    const id = appsumoCodeId('AW-7K3M-Q9ZD-4HXP-2B8N')
    expect(id).toMatch(/^[0-9a-f]{64}$/)
    expect(appsumoCodeId('aw7k3mq9zd4hxp2b8n')).toBe(id)
    expect(appsumoCodeId('AW-7K3M-Q9ZD-4HXP-2B8M')).not.toBe(id)
  })
})

describe('the switch', () => {
  it('is on in dev, off in prd until it is turned on', () => {
    expect(appsumoRedemptionEnabled({ NEXT_PUBLIC_ENV: 'dev' })).toBe(true)
    expect(appsumoRedemptionEnabled({ NODE_ENV: 'development' })).toBe(true)
    expect(appsumoRedemptionEnabled({ NEXT_PUBLIC_ENV: 'prd' })).toBe(false)
    expect(appsumoRedemptionEnabled({})).toBe(false)
    expect(appsumoRedemptionEnabled({ NEXT_PUBLIC_ENV: 'prd', APPSUMO_REDEMPTION: 'on' })).toBe(true)
    expect(appsumoRedemptionEnabled({ NEXT_PUBLIC_ENV: 'dev', APPSUMO_REDEMPTION: 'off' })).toBe(false)
  })

  it('stays off without billing, where there is no plan to raise', () => {
    expect(appsumoRedemptionEnabled({ NEXT_PUBLIC_ENV: 'dev', ANTWORK_BILLING_OFF: 'true' })).toBe(false)
    expect(appsumoRedemptionEnabled({ APPSUMO_REDEMPTION: 'on', ANTWORK_BILLING_OFF: 'true' })).toBe(false)
  })
})

describe('making codes', () => {
  it('returns the codes and stores only their hashes, unused', async () => {
    const codes = await stock(3)
    expect(codes).toHaveLength(3)
    const stored = db.all(APPSUMO_CODES)
    expect(stored.map(([id]) => id).sort()).toEqual(codes.map((c) => appsumoCodeId(c)).sort())
    for (const [, doc] of stored) {
      expect(doc.status).toBe('unused')
      expect(doc.batch).toBe('test-batch')
      expect(JSON.stringify(doc)).not.toMatch(/AW-/)
    }
  })

  it('refuses a count outside 1 to 10,000', async () => {
    await expect(createAppsumoCodes(0, 'b', NOW)).rejects.toThrow()
    await expect(createAppsumoCodes(10_001, 'b', NOW)).rejects.toThrow()
  })
})

describe('redeeming', () => {
  it('gives the first code Pro for life, in place of the trial', async () => {
    const [code] = await stock(1)
    const result = await redeemAppsumoCode(BUYER, code.toLowerCase(), NOW)
    expect(result).toEqual({ plan: 'builder', codes: 1 })
    expect(tierOf()).toBe('builder')
    expect(resolvePlanEntitlements(user(), NOW).lifetime).toBe(true)
    // The trial ends now: a refund later drops to Free, not back into it.
    expect((user().proTrialEndsAt as Timestamp).toMillis()).toBe(NOW)
    expect(db.read(APPSUMO_CODES, appsumoCodeId(code) as string)).toMatchObject({ status: 'redeemed', redeemedBy: BUYER })
  })

  it('stacks a second, third and fourth code: Business, Scale, then Agency', async () => {
    const codes = await stock(4)
    await redeemAppsumoCode(BUYER, codes[0], NOW)
    expect(await redeemAppsumoCode(BUYER, codes[1], NOW)).toEqual({ plan: 'business', codes: 2 })
    expect(tierOf()).toBe('business')
    expect(await redeemAppsumoCode(BUYER, codes[2], NOW)).toEqual({ plan: 'scale', codes: 3 })
    expect(tierOf()).toBe('scale')
    expect(await redeemAppsumoCode(BUYER, codes[3], NOW)).toEqual({ plan: 'agency', codes: 4 })
    expect(tierOf()).toBe('agency')
    expect(resolvePlanEntitlements(user(), NOW).accountLimit).toBe(100)
  })

  it('refuses a fifth code and leaves it unused for someone else', async () => {
    const codes = await stock(5)
    for (const code of codes.slice(0, 4)) await redeemAppsumoCode(BUYER, code, NOW)
    expect(await refusal(redeemAppsumoCode(BUYER, codes[4], NOW))).toBe('limit_reached')
    expect(db.read(APPSUMO_CODES, appsumoCodeId(codes[4]) as string)?.status).toBe('unused')
    expect(user().appsumoCodes).toHaveLength(4)
    expect(await redeemAppsumoCode(OTHER, codes[4], NOW)).toEqual({ plan: 'builder', codes: 1 })
  })

  it('says a code is already on this account, or used by another', async () => {
    const [code] = await stock(1)
    await redeemAppsumoCode(BUYER, code, NOW)
    expect(await refusal(redeemAppsumoCode(BUYER, code, NOW))).toBe('already_yours')
    expect(await refusal(redeemAppsumoCode(OTHER, code, NOW))).toBe('used')
    expect(tierOf(OTHER)).not.toBe('builder')
  })

  it('refuses a code that was never made, or cannot be one', async () => {
    expect(await refusal(redeemAppsumoCode(BUYER, generateAppsumoCode(), NOW))).toBe('invalid')
    expect(await refusal(redeemAppsumoCode(BUYER, 'hello', NOW))).toBe('invalid')
  })

  it('refuses a refunded code', async () => {
    const [code] = await stock(1)
    await refundAppsumoCodes([code], NOW)
    expect(await refusal(redeemAppsumoCode(BUYER, code, NOW))).toBe('refunded')
  })

  it('refuses while a subscription is billing, and leaves the code unused', async () => {
    const [code] = await stock(1)
    db.seed('users', BUYER, { billingModel: 'plans', proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'builder' }, NOW - DAY)
    expect(await refusal(redeemAppsumoCode(BUYER, code, NOW))).toBe('has_subscription')
    expect(db.read(APPSUMO_CODES, appsumoCodeId(code) as string)?.status).toBe('unused')
  })

  it('accepts a subscription already cancelled to the end of its period', async () => {
    const [code] = await stock(1)
    db.seed(
      'users',
      BUYER,
      { billingModel: 'plans', proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'builder', proCancelAtPeriodEnd: true },
      NOW - DAY
    )
    expect(await redeemAppsumoCode(BUYER, code, NOW)).toEqual({ plan: 'builder', codes: 1 })
  })

  it('moves an account from per-account pricing onto the plans', async () => {
    const [code] = await stock(1)
    db.seed('users', BUYER, { billingModel: 'usage' }, Date.parse('2026-09-01T00:00:00Z'))
    await redeemAppsumoCode(BUYER, code, NOW)
    expect(user().billingModel).toBe('plans')
    expect(tierOf()).toBe('builder')
  })

  it('refuses an account still paying per account', async () => {
    const [code] = await stock(1)
    db.seed('users', BUYER, { billingModel: 'usage', accountSubscriptionId: 'sub_acc' }, Date.parse('2026-09-01T00:00:00Z'))
    expect(await refusal(redeemAppsumoCode(BUYER, code, NOW))).toBe('has_subscription')
  })

  it('brings paused accounts back and records plan_source = appsumo on the person', async () => {
    const [code] = await stock(1)
    await redeemAppsumoCode(BUYER, code, NOW)
    expect(enforce).toHaveBeenCalledWith(BUYER)
    const [distinctId, event, props, person] = capture.mock.calls[0]
    expect(distinctId).toBe(BUYER)
    expect(event).toBe('lifetime_code_redeemed')
    expect(props).toMatchObject({ plan: 'pro', codes: 1 })
    expect(person.set).toMatchObject({ plan_source: 'appsumo', lifetime_plan: 'pro', lifetime_codes: 1 })
  })
})

describe('refunds', () => {
  it('drop the account one tier per refunded code', async () => {
    const codes = await stock(2)
    await redeemAppsumoCode(BUYER, codes[0], NOW)
    await redeemAppsumoCode(BUYER, codes[1], NOW)
    const [result] = await refundAppsumoCodes([codes[1]], NOW)
    expect(result).toMatchObject({ outcome: 'refunded', userId: BUYER, plan: 'pro' })
    expect(tierOf()).toBe('builder')
    expect(db.read(APPSUMO_CODES, appsumoCodeId(codes[1]) as string)?.status).toBe('refunded')
  })

  it('step down from four codes one tier at a time: Scale, Business, Pro, then Free', async () => {
    const codes = await stock(4)
    for (const code of codes) await redeemAppsumoCode(BUYER, code, NOW)
    expect(tierOf()).toBe('agency')
    const steps: Array<[string, string, number | null]> = [
      ['scale', 'scale', 50],
      ['business', 'business', 25],
      ['pro', 'builder', 10],
      ['free', 'free', PLANS.free.accounts],
    ]
    for (const [i, [plan, tier, accounts]] of steps.entries()) {
      const [result] = await refundAppsumoCodes([codes[3 - i]], NOW + DAY)
      expect(result).toMatchObject({ outcome: 'refunded', userId: BUYER, plan })
      expect(tierOf()).toBe(tier)
      expect(resolvePlanEntitlements(user(), NOW + DAY).accountLimit).toBe(accounts)
    }
  })

  it('drop to Free from the last code, keeping everything else on the account', async () => {
    const [code] = await stock(1)
    await redeemAppsumoCode(BUYER, code, NOW)
    const [result] = await refundAppsumoCodes([code], NOW + DAY)
    expect(result).toMatchObject({ outcome: 'refunded', userId: BUYER, plan: 'free' })
    expect(tierOf()).toBe('free')
    expect(user().email).toBe('buyer@example.com')
    // Accounts above Free's limit are paused, never removed.
    expect(enforce).toHaveBeenLastCalledWith(BUYER)
    const [, event, , person] = capture.mock.calls[capture.mock.calls.length - 1]
    expect(event).toBe('lifetime_code_refunded')
    expect(person.unset).toEqual(expect.arrayContaining(['plan_source', 'lifetime_plan']))
  })

  it('void a code nobody redeemed, so it never can be', async () => {
    const [code] = await stock(1)
    expect(await refundAppsumoCodes([code], NOW)).toEqual([expect.objectContaining({ outcome: 'voided' })])
    expect(db.read(APPSUMO_CODES, appsumoCodeId(code) as string)?.status).toBe('refunded')
    expect(enforce).not.toHaveBeenCalled()
  })

  it('are safe to run twice on the same list', async () => {
    const codes = await stock(2)
    await redeemAppsumoCode(BUYER, codes[0], NOW)
    await redeemAppsumoCode(BUYER, codes[1], NOW)
    await refundAppsumoCodes([codes[1]], NOW)
    expect(await refundAppsumoCodes([codes[1]], NOW)).toEqual([expect.objectContaining({ outcome: 'already_refunded' })])
    expect(tierOf()).toBe('builder')
  })

  it('name a code they do not know, without stopping the rest', async () => {
    const [code] = await stock(1)
    const results = await refundAppsumoCodes(['nonsense', generateAppsumoCode(), code], NOW)
    expect(results.map((r) => r.outcome)).toEqual(['invalid', 'unknown', 'voided'])
  })
})
