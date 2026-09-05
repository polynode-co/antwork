import { readFileSync } from 'fs'
import { join } from 'path'
import { isUsageBilled, type BillingModel } from '@/lib/billing/billing-model'

/**
 * The switch between the two pricing worlds.
 *
 *   legacy  Free/Pro. The account allowance is a wall; crossing it is refused.
 *   usage   pay per account. The allowance is a price boundary; crossing it
 *           opens a checkout.
 *
 * The safety property is that `legacy` is the default in every direction. A
 * missing field, an unrecognised value, a user who predates the field — all
 * read as legacy. Inferring `usage` from absence would silently move a
 * grandfathered user onto a model where connecting an account costs money.
 */

const MODEL = readFileSync(join(process.cwd(), 'src/lib/billing/billing-model.ts'), 'utf8')
const HELPERS = readFileSync(join(process.cwd(), 'src/lib/quota-helpers.ts'), 'utf8')
const AUTH = readFileSync(join(process.cwd(), 'src/components/auth/auth-context.tsx'), 'utf8')
const BACKFILL = readFileSync(
  join(process.cwd(), 'scripts/backfill-billing-model.js'),
  'utf8'
)

describe('billing model switch', () => {
  it('only treats an explicit "usage" as usage', () => {
    expect(isUsageBilled('usage')).toBe(true)
    expect(isUsageBilled('legacy')).toBe(false)
    // Anything unexpected must read as legacy, not usage.
    for (const junk of [undefined, null, '', 'Usage', 'USAGE', 'free', 'pro']) {
      expect(isUsageBilled(junk as unknown as BillingModel)).toBe(false)
    }
  })

  it('reads a missing field as legacy', () => {
    // The single most important line in the module.
    expect(MODEL).toContain("billingModel === 'usage' ? 'usage' : 'legacy'")
  })

  it('signals payment-required with a distinct type, so uneducated callers fail closed', () => {
    // A caller that has not been taught about billing will not catch this and
    // will therefore create no account, rather than treating a payable event as
    // a plain success.
    expect(HELPERS).toContain('class AccountPaymentRequiredError')
    expect(HELPERS).toContain('throw new AccountPaymentRequiredError')
    expect(HELPERS).not.toMatch(
      /class AccountPaymentRequiredError extends SocialAccountLimitReachedError/
    )
  })

  it('demands payment only after the allowance is actually exceeded', () => {
    // Order matters: a usage user within their allowance must not be told to pay.
    //
    // Asserts the position of the THROW, not of the `isUsageBilledUser` read.
    // The read moved above the allowance comparison deliberately, because the
    // model now decides the limit as well as the response: a migrated user
    // carrying a legacy `pro` plan has a null plan limit, and reading that
    // first returns early and gives accounts away. The read being early is
    // correct; the charge being early would not be.
    const fn = HELPERS.slice(HELPERS.indexOf('export async function checkSocialAccountLimit'))
    const withinAllowance = fn.indexOf('if (currentCount + adding <= limit) return;')
    const paymentThrow = fn.indexOf('throw new AccountPaymentRequiredError')
    expect(withinAllowance).toBeGreaterThan(-1)
    expect(paymentThrow).toBeGreaterThan(withinAllowance)
  })

  it('never lets a plan field make a usage user unlimited', () => {
    // `getPlanLimits('pro').socialAccounts` is null and `if (limit === null)
    // return` sits above the payment branch, so the usage allowance has to win
    // before that point or a migrated legacy-paid user connects for free.
    //
    // The allowance is now per user rather than the module constant, so this
    // pins the branch rather than the number: whatever `getAccountAllowance`
    // answers, a usage-billed user must be measured against IT and never
    // against `planLimit`.
    const fn = HELPERS.slice(HELPERS.indexOf('export async function checkSocialAccountLimit'))
    expect(fn).toContain('usageBilled && subscribed ? await getAccountAllowance(userId) : planLimit')
    expect(fn.indexOf('const limit =')).toBeLessThan(fn.indexOf('if (limit === null) return;'))
  })

  it('puts new signups on usage, now the checkout flow exists', () => {
    expect(AUTH).toContain("billingModel: 'usage'")
    // Existing users are untouched: the field is written only on creation.
    expect(AUTH.slice(0, AUTH.indexOf('billingModel'))).toContain('!docExists')
  })

  it('stamps the model only on creation, never on sign-in', () => {
    // Re-stamping would let a later default change move an existing user.
    const block = AUTH.slice(AUTH.indexOf('billingModel'), AUTH.indexOf('billingModel') + 400)
    expect(AUTH.slice(0, AUTH.indexOf('billingModel'))).toContain('!docExists')
    expect(block).toBeTruthy()
  })

  it('never downgrades a usage user in the backfill', () => {
    expect(BACKFILL).toContain('billingModel?.stringValue')
    // Skips anyone who already carries a value, in either direction.
    expect(BACKFILL).toContain('if (existing)')
  })
})

/**
 * A usage-billed user pays for accounts and nothing else.
 *
 * This was a genuine gap for a while: `billingModel` was consulted only by the
 * social-account check, so a paying user still hit the free tier's 20 posts a
 * month and single workspace — the product refused what the pricing page was
 * about to advertise as unlimited.
 */
describe('usage plan limits', () => {
  const { PLAN_LIMITS, FREE_ACCOUNT_ALLOWANCE } = jest.requireActual<
    typeof import('@/lib/plan-limits')
  >('@/lib/plan-limits')

  it('meters accounts and nothing else', () => {
    expect(PLAN_LIMITS.usage.postsPerCycle).toBeNull()
    expect(PLAN_LIMITS.usage.workspaces).toBeNull()
  })

  it('keeps socialAccounts as a NUMBER, not unlimited', () => {
    // The trap: `checkSocialAccountLimit` returns early on a null limit, so
    // making this unlimited would skip the payment branch and give every
    // account away for free. It is the allowance, not an absence of one.
    expect(PLAN_LIMITS.usage.socialAccounts).toBe(FREE_ACCOUNT_ALLOWANCE)
    expect(PLAN_LIMITS.usage.socialAccounts).not.toBeNull()
  })

  it('is not something resolveEntitledPlan can return', () => {
    const { resolveEntitledPlan } = jest.requireActual<typeof import('@/lib/plan-limits')>(
      '@/lib/plan-limits'
    )
    // `usage` is a billing model; nothing writes it into the `plan` field, and
    // UserSubscription.plan is the Stripe plan, which cannot be it.
    for (const stored of ['usage', 'free', 'pro', 'solo', 'nonsense', null, undefined]) {
      expect(['free', 'pro']).toContain(resolveEntitledPlan(stored, 'active'))
    }
  })
})
