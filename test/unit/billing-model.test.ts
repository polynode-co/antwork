import { readFileSync } from 'fs'
import { join } from 'path'
import {
  isUsageBilled,
  plansLaunchedAt,
  resolveBillingModel,
  USAGE_BILLING_LAUNCHED_AT,
  type BillingModel,
} from '@/lib/billing/billing-model'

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

  it('reaches plans only by an explicit value until the plans launch', () => {
    const after = USAGE_BILLING_LAUNCHED_AT + 86_400_000
    expect(resolveBillingModel('plans', null, null)).toBe('plans')
    expect(resolveBillingModel(undefined, after, null)).toBe('usage')
    expect(resolveBillingModel('usage', after, null)).toBe('usage')
  })

  it('puts every document born after the plans launch on plans, whatever it stores', () => {
    const launch = Date.parse('2026-10-26T00:00:00Z')
    // A stale tab still sends `billingModel: 'usage'` on create.
    expect(resolveBillingModel('usage', launch, launch)).toBe('plans')
    expect(resolveBillingModel(undefined, launch + 1, launch)).toBe('plans')
    // Born before the launch: unchanged.
    expect(resolveBillingModel('usage', launch - 1, launch)).toBe('usage')
    expect(resolveBillingModel(undefined, launch - 1, launch)).toBe('usage')
  })

  it('reads the plans launch from the environment, unset meaning not launched', () => {
    const saved = process.env.PLANS_LAUNCHED_AT
    try {
      delete process.env.PLANS_LAUNCHED_AT
      expect(plansLaunchedAt()).toBeNull()
      process.env.PLANS_LAUNCHED_AT = 'not a date'
      expect(plansLaunchedAt()).toBeNull()
      process.env.PLANS_LAUNCHED_AT = '2026-10-26T00:00:00Z'
      expect(plansLaunchedAt()).toBe(Date.parse('2026-10-26T00:00:00Z'))
    } finally {
      if (saved === undefined) delete process.env.PLANS_LAUNCHED_AT
      else process.env.PLANS_LAUNCHED_AT = saved
    }
  })

  it('reads a missing field as legacy for a document that predates the launch', () => {
    const before = USAGE_BILLING_LAUNCHED_AT - 1
    expect(resolveBillingModel(undefined, before)).toBe('legacy')
    expect(resolveBillingModel(null, before)).toBe('legacy')
    // No creation time at all is not evidence of anything.
    expect(resolveBillingModel(undefined, null)).toBe('legacy')
    expect(resolveBillingModel(undefined, undefined)).toBe('legacy')
  })

  it('reads a missing field as usage for a document born after the launch', () => {
    // The skeleton-doc path: agent-service or a server route writes the user
    // document first, the browser sees `docExists` and never stamps the model.
    // Users were walled at two accounts on a plan that no longer exists.
    expect(resolveBillingModel(undefined, USAGE_BILLING_LAUNCHED_AT)).toBe('usage')
    expect(resolveBillingModel(undefined, USAGE_BILLING_LAUNCHED_AT + 86_400_000)).toBe('usage')
  })

  it('honours an explicit value whenever the document was born', () => {
    const after = USAGE_BILLING_LAUNCHED_AT + 1
    expect(resolveBillingModel('usage', null)).toBe('usage')
    expect(resolveBillingModel('legacy', after)).toBe('legacy')
    // Junk is not absence: it fails closed, even on a new document.
    for (const junk of ['', 'Usage', 'free', 0, false]) {
      expect(resolveBillingModel(junk, after)).toBe('legacy')
    }
  })

  it('dates documents by their server createTime, not a writable field', () => {
    // `createdAt` in the document is client-writable; `createTime` is not.
    expect(MODEL).toContain('snapshot.createTime')
    expect(MODEL).not.toMatch(/resolveBillingModel\([^)]*createdAt\b/)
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

  it('lets the server, not the browser, decide a new signup\'s model', () => {
    // The browser used to stamp `billingModel: 'usage'` on create. A model the
    // client writes can be forged, and a stamped `usage` would outlive the
    // plans launch, so the document's `createTime` decides instead.
    expect(AUTH).not.toContain('billingModel:')
    expect(AUTH).toContain("{ plan: 'free', subscriptionStatus: 'active' }")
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
