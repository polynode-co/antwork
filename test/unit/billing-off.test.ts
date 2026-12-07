import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { isBillingOff, stripeSecretKey } from '@/lib/billing/billing-off'
import { hasProAccess, isComped, resolvePlanEntitlements, trialStatus } from '@/lib/billing/entitlements'
import { resolveBillingModel } from '@/lib/billing/billing-model'
import { hasBillingToManage, hasPlanPage } from '@/lib/billing/billing-portal-access'

const NOW = Date.parse('2026-12-07T12:00:00Z')
const DAY = 86_400_000

/** A user on Free after their trial, and one paying for Pro. */
const freeUser = { billingModel: 'plans', proTrialEndsAt: NOW - 30 * DAY }
const payer = { billingModel: 'plans', proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'builder' }

function withBillingOff(value: string | undefined, run: () => void) {
  const before = process.env.ANTWORK_BILLING_OFF
  if (value === undefined) delete process.env.ANTWORK_BILLING_OFF
  else process.env.ANTWORK_BILLING_OFF = value
  try {
    run()
  } finally {
    if (before === undefined) delete process.env.ANTWORK_BILLING_OFF
    else process.env.ANTWORK_BILLING_OFF = before
  }
}

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return routeFiles(path)
    return name === 'route.ts' ? [path] : []
  })
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sourceFiles(path)
    return /\.(ts|tsx)$/.test(name) ? [path] : []
  })
}

describe('no-billing switch', () => {
  it('is off unless ANTWORK_BILLING_OFF says so', () => {
    expect(isBillingOff({})).toBe(false)
    expect(isBillingOff({ ANTWORK_BILLING_OFF: '' })).toBe(false)
    expect(isBillingOff({ ANTWORK_BILLING_OFF: 'false' })).toBe(false)
    expect(isBillingOff({ ANTWORK_BILLING_OFF: 'true' })).toBe(true)
    expect(isBillingOff({ ANTWORK_BILLING_OFF: ' TRUE ' })).toBe(true)
    expect(isBillingOff({ ANTWORK_BILLING_OFF: '1' })).toBe(true)
  })

  it('hands out no Stripe key while off, even with one set', () => {
    expect(stripeSecretKey({ STRIPE_SECRET_KEY: 'sk_test_x' })).toBe('sk_test_x')
    expect(stripeSecretKey({ STRIPE_SECRET_KEY: 'sk_test_x', ANTWORK_BILLING_OFF: 'true' })).toBeUndefined()
    expect(stripeSecretKey({})).toBeUndefined()
  })

  it('changes nothing when unset', () => {
    withBillingOff(undefined, () => {
      expect(resolvePlanEntitlements(freeUser, NOW).tier).toBe('free')
      expect(resolvePlanEntitlements(payer, NOW).tier).toBe('builder')
      expect(isComped(freeUser)).toBe(false)
      expect(hasProAccess(freeUser, NOW)).toBe(false)
      expect(trialStatus(freeUser, NOW)).toBe('used')
      expect(resolveBillingModel(undefined, 0, null)).toBe('legacy')
    })
  })

  it('makes every user the unlimited comp while on', () => {
    withBillingOff('true', () => {
      for (const user of [freeUser, payer, undefined, { billingModel: 'plans', compPlan: 'builder' }]) {
        const e = resolvePlanEntitlements(user, NOW)
        expect(e.tier).toBe('comped')
        expect(e.comped).toBe(true)
        expect(e.accountLimit).toBeNull()
        expect(e.postsPerMonth).toBeNull()
        expect(e.workspaceLimit).toBeNull()
        expect(e.mediaStorageGb).toBeNull()
        expect(e.trialEndsAt).toBeNull()
        expect(Object.values(e.features).every(Boolean)).toBe(true)
      }
      expect(isComped(freeUser)).toBe(true)
      expect(hasProAccess(freeUser, NOW)).toBe(true)
      expect(trialStatus(freeUser, NOW)).toBe('none')
      // The legacy and per-account worlds both assume Stripe.
      expect(resolveBillingModel(undefined, 0, null)).toBe('plans')
      expect(resolveBillingModel('usage', NOW, null)).toBe('plans')
    })
  })

  it('shows no plan page, portal or invoices to the app shell', () => {
    const plans = { billingModel: 'plans', plans: { tier: 'comped', comped: true } }
    expect(hasPlanPage(plans)).toBe(true)
    expect(hasPlanPage({ ...plans, billingOff: true })).toBe(false)
    const payerShell = { stripeCustomerId: 'cus_1', billingModel: 'plans', plans: { tier: 'builder' } }
    expect(hasBillingToManage(payerShell)).toBe(true)
    expect(hasBillingToManage({ ...payerShell, billingOff: true })).toBe(false)
  })

  it('builds every Stripe client from stripeSecretKey()', () => {
    const offenders = [...sourceFiles('src'), ...sourceFiles('scripts').filter((f) => f.endsWith('.ts'))]
      .filter((file) => !file.endsWith(join('billing', 'billing-off.ts')))
      .filter((file) => readFileSync(file, 'utf8').includes('process.env.STRIPE_SECRET_KEY'))
    expect(offenders).toEqual([])
  })

  // trial-status answers "no trial" by itself for a comp, so the banner's
  // read on every app load stays a quiet 200 rather than a 404.
  const ANSWERS_ITSELF = [join('src', 'app', 'api', 'billing', 'trial-status', 'route.ts')]

  it.each(
    [...routeFiles(join('src', 'app', 'api', 'stripe')), ...routeFiles(join('src', 'app', 'api', 'billing'))].filter(
      (file) => !ANSWERS_ITSELF.includes(file)
    )
  )('%s answers 404 first in every handler while off', (file) => {
    const source = readFileSync(file, 'utf8')
    const handlers = source.match(/^export (async )?function (GET|POST|PUT|PATCH|DELETE)\b/gm) ?? []
    expect(handlers.length).toBeGreaterThan(0)
    expect(source.match(/billingOffNotFound\(\)/g)?.length).toBe(handlers.length)
  })

  it.each([join('src', 'app', 'api', 'cron', 'billing-reconcile', 'route.ts'), join('src', 'app', 'api', 'cron', 'pro-trial-sweep', 'route.ts')])(
    '%s does nothing while off',
    (file) => {
      expect(readFileSync(file, 'utf8')).toContain("if (isBillingOff()) return NextResponse.json({ success: true, skipped: 'billing_off' })")
    }
  )
})
