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

  it('checks the model only after the allowance is actually exceeded', () => {
    // Order matters: a usage user within their allowance must not be told to pay.
    const fn = HELPERS.slice(HELPERS.indexOf('export async function checkSocialAccountLimit'))
    const withinAllowance = fn.indexOf('if (currentCount + adding <= limit) return;')
    const paymentCheck = fn.indexOf('isUsageBilledUser(userId)')
    expect(withinAllowance).toBeGreaterThan(-1)
    expect(paymentCheck).toBeGreaterThan(withinAllowance)
  })

  it('is off for new signups until the checkout flow is wired', () => {
    // Stamping `usage` before the callbacks can open a checkout would give a new
    // user an unhandled error on their third account.
    expect(AUTH).toContain("billingModel: 'legacy'")
    expect(AUTH).not.toContain("billingModel: 'usage'")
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
