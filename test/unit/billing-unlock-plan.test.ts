import { billingHref, unlockPlanFor } from '@/lib/billing/billing-link'
import { upgradeUrl } from '@/lib/billing/team-limits'

const free = { tier: 'free' as const, comped: false, paid: null, trialPlan: null, accountsHeld: 1 }

describe('unlockPlanFor (#2642: the plan a limit lands on, first on /billing)', () => {
  it('a Free user stopped by a limit is offered Pro', () => {
    expect(unlockPlanFor({ plan: null, reason: 'post_limit' }, free)).toBe('builder')
    expect(unlockPlanFor({ plan: 'builder', reason: 'analytics' }, free)).toBe('builder')
  })

  it('a payer at their account limit is offered the next plan up', () => {
    const pro = { tier: 'builder' as const, comped: false, paid: 'builder' as const, trialPlan: null, accountsHeld: 5 }
    expect(unlockPlanFor({ plan: null, reason: 'builder_account_limit' }, pro)).toBe('business')
  })

  it('never offers the plan they already pay for, nor anything on a comp, nor without a plan or reason', () => {
    const pro = { tier: 'builder' as const, comped: false, paid: 'builder' as const, trialPlan: null, accountsHeld: 2 }
    expect(unlockPlanFor({ plan: 'builder', reason: null }, pro)).toBeNull()
    expect(unlockPlanFor({ plan: 'builder', reason: 'analytics' }, { ...free, comped: true })).toBeNull()
    expect(unlockPlanFor({ plan: null, reason: null }, free)).toBeNull()
  })

  it('a trial user is offered the plan that holds their accounts', () => {
    const trial = { tier: 'trial' as const, comped: false, paid: null, trialPlan: 'builder' as const, accountsHeld: 7 }
    expect(unlockPlanFor({ plan: null, reason: 'trial' }, trial)).toBe('business')
  })
})

describe('workspace-limit links name the plan and the reason', () => {
  it('the API refusal and the web toast land on Pro, saying why', () => {
    expect(upgradeUrl()).toContain('/billing?plan=pro&reason=workspaces')
    expect(billingHref({ plan: 'builder', reason: 'workspaces' })).toBe('/billing?plan=pro&reason=workspaces')
  })
})
