/**
 * `trialNotice`: the trial's end as the AI (MCP `account.trialNotice`,
 * `get_post_context`) and the REST API (`GET /api/v1/usage`) tell it, in the
 * same window as the trial emails.
 */
jest.mock('@/lib/quota-helpers', () => ({
  countBillableAccounts: jest.fn(),
  countPausedAccounts: jest.fn(),
}))
jest.mock('@/lib/billing/pro-trial-sweep', () => ({ ENDING_NOTICE_DAYS: 2 }))
// The offers have their own test (`trial-offers-notice.test.ts`).
jest.mock('@/lib/billing/trial-offers-notice', () => ({ trialOffersFor: async () => null }))

import { countBillableAccounts, countPausedAccounts } from '@/lib/quota-helpers'
import { trialNotice } from '@/lib/billing/trial-notice'

const billable = countBillableAccounts as jest.Mock
const paused = countPausedAccounts as jest.Mock

const DAY = 86_400_000
const NOW = Date.parse('2026-11-04T09:00:00Z')
const trialUser = (endMs: number, extra: Record<string, unknown> = {}) => ({
  billingModel: 'plans',
  proTrialEndsAt: new Date(endMs),
  trialPlan: 'builder',
  ...extra,
})

beforeEach(() => {
  billable.mockReset().mockResolvedValue(2)
  paused.mockReset().mockResolvedValue(0)
})

describe('trialNotice', () => {
  it('says nothing earlier in the trial, and reads nothing', async () => {
    expect(await trialNotice('u', trialUser(NOW + 5 * DAY), NOW)).toBeNull()
    expect(billable).not.toHaveBeenCalled()
  })

  it('warns in the last two days, with what Free keeps and which accounts would pause', async () => {
    billable.mockResolvedValue(4)
    const n = await trialNotice('u', trialUser(NOW + 2 * DAY), NOW)
    expect(n).toMatchObject({
      state: 'ending',
      plan: 'pro',
      daysLeft: 2,
      accountsPaused: 2,
      free: { accounts: 2, postsPerMonth: 10, analytics: false },
      upgradeUrl: expect.stringMatching(/\/billing\?plan=pro&reason=trial&ref=trial_notice$/),
      instruction: expect.stringContaining('once in this conversation'),
    })
    expect(n?.userMessage).toMatch(/^Your Pro trial ends in 2 days, on Friday, November 6\./)
    expect(n?.userMessage).toContain('Your 2 newest social accounts would pause')
    expect(n?.userMessage).toContain(n!.upgradeUrl)
  })

  it('leaves the pause line out when nothing would pause', async () => {
    const n = await trialNotice('u', trialUser(NOW + 12 * 3_600_000), NOW)
    expect(n).toMatchObject({ state: 'ending', daysLeft: 1, accountsPaused: 0 })
    expect(n?.userMessage).toContain('ends in 1 day,')
    expect(n?.userMessage).not.toContain('pause')
  })

  it('says the move to Free in the week after, with the accounts paused now', async () => {
    paused.mockResolvedValue(1)
    const n = await trialNotice('u', trialUser(NOW - 3 * DAY), NOW)
    expect(n).toMatchObject({ state: 'ended', accountsPaused: 1 })
    expect(n?.daysLeft).toBeUndefined()
    expect(n?.userMessage).toMatch(/^Your Pro trial ended on Sunday, November 1, so your account is on Free now/)
    expect(n?.userMessage).toContain('1 social account is paused')
  })

  it('stops after a week on Free', async () => {
    expect(await trialNotice('u', trialUser(NOW - 8 * DAY), NOW)).toBeNull()
  })

  it('names the founding offer while it is open', async () => {
    const n = await trialNotice('u', trialUser(NOW + DAY, { foundingOfferEndsAt: new Date(NOW + DAY) }), NOW)
    expect(n?.userMessage).toContain('any yearly plan is 50% off its first year')
  })

  it('names the plan that was tried', async () => {
    const n = await trialNotice('u', trialUser(NOW + DAY, { trialPlan: 'business' }), NOW)
    expect(n).toMatchObject({ plan: 'business' })
    expect(n?.userMessage).toContain('To keep Business')
  })

  it('says nothing to a payer or a comp', async () => {
    const payer = trialUser(NOW + DAY, { proSubscriptionId: 'sub', proStatus: 'active', proPlan: 'builder' })
    expect(await trialNotice('u', payer, NOW)).toBeNull()
    expect(await trialNotice('u', trialUser(NOW + DAY, { accountAllowance: null }), NOW)).toBeNull()
  })
})
