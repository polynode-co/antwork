/**
 * #2698 (Iker, 2026-11-11): at the plan's account limit, get_connection_urls
 * says so before handing out a link, with the upgrade (the next plan's page)
 * and the swap (choosing which accounts stay active frees a slot).
 */
jest.mock('@/lib/billing/plans-summary', () => ({ getPlansSummary: jest.fn() }))
jest.mock('@/lib/workspace-access', () => ({ workspaceBillingOwner: jest.fn() }))

import { connectAccountLimitFrom } from '@/lib/connections/connect-account-limit'
import { accountLimitReason } from '@/lib/billing/billing-link'

const at = { workspaceId: 'ws1', isOwner: true }
const summary = (over: Record<string, unknown> = {}) => ({
  tier: 'free',
  trialPlan: null,
  accountLimit: 2,
  accountsUsed: 2,
  accountsPaused: 0,
  ...over,
}) as never

it('names the limit, the next plan and the swap at the limit', () => {
  const limit = connectAccountLimitFrom(summary(), at)
  expect(limit).toEqual(
    expect.objectContaining({ reached: true, plan: 'Free', used: 2, limit: 2, upgradePlan: 'Pro', canDecide: true })
  )
  expect(limit?.upgradeUrl).toMatch(/\/workspace\/ws1\/settings\?section=billing&plan=pro/)
  expect(limit?.chooseActiveUrl).toMatch(/\/workspace\/ws1\/connections\?choose=active$/)
  expect(limit?.nextStep).toMatch(/upgradeUrl/)
  expect(limit?.nextStep).toMatch(/chooseActiveUrl/)
})

it('is null with room, on Agency, or off the plans model', () => {
  expect(connectAccountLimitFrom(summary({ accountsUsed: 1 }), at)).toBeNull()
  expect(connectAccountLimitFrom(summary({ tier: 'agency', accountLimit: 100, accountsUsed: 120 }), at)).toBeNull()
  expect(connectAccountLimitFrom(null, at)).toBeNull()
})

it('reads a trial as its plan, and a member as someone who cannot decide', () => {
  const trial = connectAccountLimitFrom(summary({ tier: 'trial', trialPlan: 'business', accountLimit: 10, accountsUsed: 10 }), at)
  expect(trial?.plan).toBe('Business trial')
  expect(trial?.upgradePlan).toBe('Scale')
  const member = connectAccountLimitFrom(summary(), { workspaceId: 'ws1', isOwner: false })
  expect(member?.canDecide).toBe(false)
  expect(member?.nextStep).toMatch(/workspace owner/)
})

it('gives each plan its own limit reason', () => {
  expect(accountLimitReason('free')).toBe('account_limit')
  expect(accountLimitReason('builder')).toBe('builder_account_limit')
  expect(accountLimitReason('trial', 'builder')).toBe('trial_account_limit')
  expect(accountLimitReason('trial', 'agency')).toBe('trial')
  expect(accountLimitReason('business')).toBe('business_account_limit')
})
