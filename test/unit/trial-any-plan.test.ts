/**
 * The no-card trial of any paid plan (Iker, 2026-10-29).
 *
 *   1. Every sign-up gets `PLANS.trialDays` of Pro, then Free.
 *   2. Choosing a paid plan's trial gives that plan: Pro, Business, Scale or
 *      Agency, with that plan's limits and, for Agency, its features.
 *   3. One trial per account, ever. Inside it, choosing another plan moves
 *      the trial and keeps its end; once it is used, the plan is bought.
 *   4. Users moved onto the plans at launch keep a 30-day trial.
 */
import { readFileSync } from 'fs'
import { join } from 'path'

const DAY = 86_400_000
const NOW = Date.parse('2026-11-02T09:00:00Z')

// --- A tiny Firestore: one user document, a transaction, the writes. -------

let userDoc: Record<string, unknown> | undefined
let createdAtMs: number | null
const createTime = () => (createdAtMs === null ? undefined : { toMillis: () => createdAtMs as number })
const writes: Record<string, unknown>[] = []
const events: Array<{ event: string; props: Record<string, unknown> }> = []
const enforced: string[] = []

jest.mock('firebase-admin/firestore', () => ({
  Timestamp: { fromMillis: (ms: number) => ({ toMillis: () => ms }), now: () => ({ toMillis: () => NOW }) },
}))
jest.mock('@/lib/firebase-admin', () => {
  const ref = {
    id: 'u1',
    get: async () => ({ data: () => userDoc, createTime: createTime() }),
  }
  return {
    getAdminDb: () => ({
      collection: () => ({ doc: () => ref }),
      runTransaction: async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          get: async () => ({ data: () => userDoc, createTime: createTime() }),
          update: (_ref: unknown, fields: Record<string, unknown>) => {
            writes.push(fields)
            userDoc = { ...userDoc, ...fields }
          },
        }),
    }),
  }
})
jest.mock('@/lib/server-analytics', () => ({
  captureServer: async (_id: string, event: string, props: Record<string, unknown>) => {
    events.push({ event, props })
  },
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: async () => {} }))
jest.mock('@/lib/billing/pro-subscription', () => ({
  enforcePlanAccountLimit: async (id: string) => {
    enforced.push(id)
    return { paused: 0, restored: 0 }
  },
}))

import {
  PAID_PLANS,
  PLANS,
  PLAN_FEATURES,
  planHasFeature,
  resolvePlanEntitlements,
  trialStatus,
  type PaidPlan,
} from '@/lib/billing/entitlements'
import { chooseTrialPlan } from '@/lib/billing/choose-trial'
import { hasFeature } from '@/lib/billing/agency-features'
import { PLAN_COPY_VARS } from '@/lib/billing/plan-copy-vars'
import en from '@/messages/en.json'
import es from '@/messages/es.json'

const millis = (value: unknown) => (value as { toMillis: () => number }).toMillis()

beforeEach(() => {
  writes.length = 0
  events.length = 0
  enforced.length = 0
  createdAtMs = NOW - 2 * DAY
  userDoc = { billingModel: 'plans' }
  jest.spyOn(Date, 'now').mockReturnValue(NOW)
})

afterEach(() => jest.restoreAllMocks())

describe('the sign-up trial', () => {
  it('is a week of Pro, then Free', () => {
    expect(PLANS.trialDays).toBe(7)
    const born = NOW - 2 * DAY
    const inside = resolvePlanEntitlements({}, NOW, born)
    expect(inside).toMatchObject({ tier: 'trial', trialPlan: 'builder', accountLimit: PLANS.builder.accounts })
    expect(inside.trialEndsAt).toBe(born + PLANS.trialDays * DAY)
    // The sweep's world: a week after sign-up the derived trial has passed.
    expect(resolvePlanEntitlements({}, born + PLANS.trialDays * DAY, born).tier).toBe('free')
  })
})

describe('a trial of each paid plan', () => {
  it.each(PAID_PLANS)("gives %s's limits and features", (plan) => {
    const e = resolvePlanEntitlements({ proTrialEndsAt: new Date(NOW + DAY), trialPlan: plan }, NOW)
    expect(e.tier).toBe('trial')
    expect(e.trialPlan).toBe(plan)
    expect(e.accountLimit).toBe(PLANS[plan].accounts)
    expect(e.features).toEqual(PLANS[plan].features)
    expect(e.analytics).toBe(true)
  })

  it('reads a trial with no stored plan as Pro, as every trial was before', () => {
    expect(resolvePlanEntitlements({ proTrialEndsAt: new Date(NOW + DAY) }, NOW).trialPlan).toBe('builder')
    expect(resolvePlanEntitlements({ proTrialEndsAt: new Date(NOW + DAY), trialPlan: 'enterprise' }, NOW).trialPlan).toBe(
      'builder'
    )
  })

  it('opens every Agency feature during an Agency trial, and closes them when it ends', async () => {
    const trying = { proTrialEndsAt: new Date(NOW + DAY), trialPlan: 'agency' }
    for (const feature of PLAN_FEATURES) {
      expect(planHasFeature(resolvePlanEntitlements(trying, NOW), feature)).toBe(true)
    }
    userDoc = { billingModel: 'plans', ...trying }
    for (const feature of PLAN_FEATURES) expect(await hasFeature('u1', feature)).toBe(true)

    userDoc = { billingModel: 'plans', proTrialEndsAt: new Date(NOW - DAY), trialPlan: 'agency' }
    for (const feature of PLAN_FEATURES) expect(await hasFeature('u1', feature)).toBe(false)
  })
})

describe('one trial per account', () => {
  it('says where an account stands', () => {
    expect(trialStatus({ proTrialEndsAt: new Date(NOW + DAY) }, NOW)).toBe('active')
    expect(trialStatus({ proTrialEndsAt: new Date(NOW - DAY) }, NOW)).toBe('used')
    // Paying ends the trial by setting its end to now, so it stays used.
    expect(trialStatus({ proTrialEndsAt: new Date(NOW) }, NOW)).toBe('used')
    expect(trialStatus({}, NOW)).toBe('available')
    expect(trialStatus({ proSubscriptionId: 'sub_1', proStatus: 'active' }, NOW)).toBe('none')
    expect(trialStatus({ accountAllowance: null }, NOW)).toBe('none')
  })

  it.each(PAID_PLANS)('starts a fresh %s trial of trialDays for an account that never had one', async (plan) => {
    // No createTime to derive from and nothing stored: never trialled.
    createdAtMs = null
    userDoc = { billingModel: 'plans' }
    const result = await chooseTrialPlan('u1', plan, NOW)
    expect(result).toEqual({ ok: true, started: true, trialPlan: plan, trialEndsAt: NOW + PLANS.trialDays * DAY })
    expect(writes[0].trialPlan).toBe(plan)
    expect(millis(writes[0].proTrialEndsAt)).toBe(NOW + PLANS.trialDays * DAY)
    expect(millis(writes[0].proTrialStartedAt)).toBe(NOW)
    expect(events[0]).toMatchObject({
      event: 'trial_started',
      props: { trial_plan: plan, trial_days: PLANS.trialDays, source: 'choice' },
    })
    expect(enforced).toEqual(['u1'])
  })

  it('moves a running trial to another plan and keeps its end date', async () => {
    const end = NOW + 3 * DAY
    userDoc = { billingModel: 'plans', proTrialEndsAt: new Date(end) }
    const first = await chooseTrialPlan('u1', 'business', NOW)
    expect(first).toEqual({ ok: true, started: false, trialPlan: 'business', trialEndsAt: end })
    expect(writes[0]).not.toHaveProperty('proTrialEndsAt')
    expect(events[0]).toMatchObject({ event: 'trial_plan_switched', props: { from: 'builder', to: 'business', days_left: 3 } })

    // A day later, on to Agency: still the same end, never a fresh week.
    const second = await chooseTrialPlan('u1', 'agency', NOW + DAY)
    expect(second).toMatchObject({ ok: true, started: false, trialPlan: 'agency', trialEndsAt: end })
    expect(resolvePlanEntitlements(userDoc, NOW + DAY)).toMatchObject({
      tier: 'trial',
      trialPlan: 'agency',
      trialEndsAt: end,
      accountLimit: PLANS.agency.accounts,
    })
  })

  it("stamps the sign-up trial's derived end when a plan is chosen inside it", async () => {
    createdAtMs = NOW - 2 * DAY
    userDoc = { billingModel: 'plans' }
    const result = await chooseTrialPlan('u1', 'scale', NOW)
    const end = NOW - 2 * DAY + PLANS.trialDays * DAY
    expect(result).toMatchObject({ ok: true, started: false, trialEndsAt: end })
    expect(millis(writes[0].proTrialEndsAt)).toBe(end)
  })

  it('refuses a second trial once the first is used, and changes nothing', async () => {
    userDoc = { billingModel: 'plans', proTrialEndsAt: new Date(NOW - DAY), trialPlan: 'business' }
    expect(await chooseTrialPlan('u1', 'agency', NOW)).toEqual({ ok: false, reason: 'trial_used' })
    // A sign-up whose derived week has passed has used it too.
    createdAtMs = NOW - (PLANS.trialDays + 1) * DAY
    userDoc = { billingModel: 'plans' }
    expect(await chooseTrialPlan('u1', 'builder', NOW)).toEqual({ ok: false, reason: 'trial_used' })
    expect(writes).toEqual([])
    expect(events).toEqual([])
  })

  it('refuses a payer, a comp and anyone not on the plans', async () => {
    userDoc = { billingModel: 'plans', proSubscriptionId: 'sub_1', proStatus: 'active', proPlan: 'builder' }
    expect(await chooseTrialPlan('u1', 'agency', NOW)).toEqual({ ok: false, reason: 'not_eligible' })
    userDoc = { billingModel: 'plans', accountAllowance: null }
    expect(await chooseTrialPlan('u1', 'agency', NOW)).toEqual({ ok: false, reason: 'not_eligible' })
    userDoc = { billingModel: 'usage' }
    expect(await chooseTrialPlan('u1', 'agency', NOW)).toEqual({ ok: false, reason: 'not_on_plans' })
    expect(writes).toEqual([])
  })
})

describe('the migration', () => {
  it('keeps 30 days for existing users, whatever a sign-up gets', () => {
    expect(PLANS.migrationTrialDays).toBe(30)
    const script = readFileSync(join(process.cwd(), 'scripts/migrate-to-plans.js'), 'utf8')
    expect(script).toContain('PLANS_CONFIG.migrationTrialDays : Number(TRIAL_ARG)')
    expect(script).not.toMatch(/=== undefined \? PLANS_CONFIG\.trialDays/)
  })
})

describe('the copy quotes trialDays', () => {
  const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8')

  it('fills {trial} from plans.json', () => {
    expect(PLAN_COPY_VARS.trial).toBe(PLANS.trialDays)
  })

  it.each([['en', en], ['es', es]] as const)('%s: every paid card offers the trial with the placeholder, never a typed number', (_l, m) => {
    const plans = m.aiNative.pricingPage.plans as unknown as Record<PaidPlan, { cta: string }>
    // The button says "Start for free" (Iker, 2026-10-29); the trial length lives in the line under it.
    for (const plan of PAID_PLANS) expect(plans[plan].cta).toBeTruthy()
    expect(m.plans.page.cards.startTrialSub).toContain('{trial}')
    expect(m.plans.page.tier.trial).toContain('{plan}')
    expect(JSON.stringify(m)).not.toMatch(/14[- ]day trial|14 days of Pro|14 días de Pro|prueba de 14 días de Pro/)
  })

  it('states the sign-up trial at its length in the static llms files', () => {
    for (const file of ['public/llms.txt', 'public/llms-full.txt']) {
      expect(read(file)).toContain(`${PLANS.trialDays}-day Pro trial`)
      expect(read(file)).not.toMatch(/14-day Pro trial|On day 14/)
    }
  })

  it("never types Antwork's trial length into a comparison or a blog post", () => {
    const files = [
      'content/compare/en/antwork-vs-buffer.mdx',
      'content/compare/en/antwork-vs-hootsuite.mdx',
      'content/compare/en/buffer-alternatives.mdx',
      'content/compare/en/hootsuite-alternatives.mdx',
      'content/compare/es/antwork-vs-hootsuite.mdx',
      'content/compare/es/buffer-alternatives.mdx',
      'content/compare/es/hootsuite-alternatives.mdx',
      'content/blog/en/headless-social-media-automation-for-developers.mdx',
      'content/blog/en/ai-agents-vs-assistants-social-media-autonomy-in-2026.mdx',
      'content/blog/en/ai-digital-marketing-agency-scaling-blueprint.mdx',
      'content/blog/en/ai-build-in-public-playbook-mcp-social-media-agents.mdx',
    ]
    for (const file of files) {
      expect(`${file}: ${read(file)}`).not.toMatch(/14[- ]day Pro|14 days of Pro|14 días de Pro|Pro free for 14/)
    }
  })
})
