import { smallestPlanHolding, trialPlanFit } from '@/lib/billing/billing-link'
import { planFitFacts } from '@/lib/billing/pro-trial-sweep'
import { PAID_PLAN_NAMES, PLANS } from '@/lib/billing/entitlements'
import { proTrialEnding } from '@/lib/emails/lifecycle/pro-trial-ending'
import { proTrialEndingUpdate } from '@/lib/emails/lifecycle/pro-trial-ending-update'
import { proTrialEnded } from '@/lib/emails/lifecycle/pro-trial-ended'

jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => ({}) }))
jest.mock('@/lib/server-analytics', () => ({ captureServer: async () => {} }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: async () => {} }))

/**
 * The trial emails pitch the paid plan that holds every connected account,
 * not always the trial's: a Pro trial with 7 accounts is told Business.
 */
describe('smallestPlanHolding / trialPlanFit', () => {
  it.each([
    [0, 'builder', true],
    [2, 'builder', true],
    [5, 'builder', true],
    [6, 'business', false],
    [10, 'business', false],
    [11, 'scale', false],
    [31, 'agency', false],
    // Agency bills accounts above its 100, so it holds any count.
    [101, 'agency', false],
  ])('%i accounts on a Pro trial: %s', (accounts, plan, fits) => {
    expect(smallestPlanHolding(accounts)).toBe(plan)
    expect(trialPlanFit(accounts, 'builder')).toEqual({ plan, fitsTrialPlan: fits })
  })

  it("keeps a bigger trial's plan rather than pitching a smaller one", () => {
    expect(trialPlanFit(3, 'business')).toEqual({ plan: 'business', fitsTrialPlan: true })
    expect(trialPlanFit(12, 'business')).toEqual({ plan: 'scale', fitsTrialPlan: false })
  })

  it('takes every figure from plans.json and the display name, never "builder"', () => {
    expect(planFitFacts(7, 'builder')).toEqual({
      accounts_connected: 7,
      trial_plan_accounts: PLANS.builder.accounts,
      accounts_over_trial_plan: 7 - PLANS.builder.accounts,
      fits_trial_plan: false,
      recommended_plan: PAID_PLAN_NAMES.business,
      recommended_plan_id: 'business',
      recommended_plan_accounts: PLANS.business.accounts,
      recommended_plan_price_monthly: PLANS.business.monthlyUsd,
      recommended_plan_price_yearly: PLANS.business.yearlyUsd,
    })
    expect(planFitFacts(2, 'builder')).toMatchObject({ recommended_plan: 'Pro', recommended_plan_id: 'pro', fits_trial_plan: true })
  })
})

/**
 * Just enough Liquid to render these templates: `{{ a.b }}`, and
 * `{% if %}/{% elsif %}/{% else %}/{% endif %}` over `and`/`or` and the
 * comparisons they use. PostHog's renderer is the real one; this checks
 * the branches read as sentences.
 */
function renderLiquid(template: string, props: Record<string, unknown>, locale: 'en' | 'es' = 'en'): string {
  const vars: Record<string, unknown> = {}
  const scope: Record<string, unknown> = { event: { properties: props }, person: { properties: { locale } } }
  const value = (expr: string): unknown => {
    const e = expr.split('|')[0].trim()
    if (/^-?\d+(\.\d+)?$/.test(e)) return Number(e)
    if (/^'.*'$|^".*"$/.test(e)) return e.slice(1, -1)
    if (e === 'true' || e === 'false') return e === 'true'
    if (e === 'blank' || e === 'nil') return undefined
    if (e in vars) return vars[e]
    // PostHog's own variables (`unsubscribe_url`), left as a marker.
    if (/^\w+$/.test(e)) return `[${e}]`
    if (!/^(event|person)\./.test(e)) throw new Error(`unknown expression ${e}`)
    return e.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], scope)
  }
  const blank = (v: unknown) => v === undefined || v === null || v === ''
  const truthy = (cond: string): boolean =>
    cond.split(/\s+or\s+/).some((alt) =>
      alt.split(/\s+and\s+/).every((part) => {
        const m = part.match(/^(.+?)\s*(==|!=|>=|<=|>|<)\s*(.+)$/)
        if (!m) {
          const v = value(part)
          return v !== undefined && v !== null && v !== false
        }
        const [a, b] = [value(m[1]), value(m[3])]
        const isBlank = m[3].trim() === 'blank'
        switch (m[2]) {
          case '==':
            return isBlank ? blank(a) : a === b
          case '!=':
            return isBlank ? !blank(a) : a !== b
          case '>=':
            return (a as number) >= (b as number)
          case '<=':
            return (a as number) <= (b as number)
          case '>':
            return (a as number) > (b as number)
          default:
            return (a as number) < (b as number)
        }
      })
    )
  const tokens = template.split(/({%[\s\S]*?%})/)
  let i = 0
  const block = (): { out: string; end: string } => {
    let out = ''
    while (i < tokens.length) {
      const t = tokens[i++]
      const tag = t.match(/^{%\s*(\w+)\s*([\s\S]*?)\s*%}$/)
      if (!tag) {
        out += t.replace(/{{\s*(.*?)\s*}}/g, (_, e) => String(value(e) ?? ''))
        continue
      }
      const [, name, arg] = tag
      if (name === 'assign') {
        // Only the greeting's first name, which these renders leave out.
        vars[arg.split('=')[0].trim()] = undefined
        continue
      }
      if (name === 'if') {
        let chosen: string | null = null
        let take = truthy(arg)
        let r = block()
        if (take) chosen = r.out
        while (r.end !== 'endif') {
          const kind = r.end.split(' ')[0]
          take = chosen === null && (kind === 'else' || truthy(r.end.slice(kind.length + 1)))
          r = block()
          if (take) chosen = r.out
        }
        out += chosen ?? ''
        continue
      }
      return { out, end: arg ? `${name} ${arg}` : name }
    }
    return { out, end: '' }
  }
  return block().out
}

/** What a reader sees: inline tags vanish, block tags break words apart. */
const text = (html: string) =>
  html
    .replace(/<\/?(strong|a)\b[^>]*>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
const base = {
  trial_plan: 'builder',
  trial_plan_id: 'pro',
  trial_plan_name: 'Pro',
  trial_days: 7,
  trial_end_at_en: 'November 12 at 09:00 (UTC)',
  trial_end_at_es: '12 de noviembre a las 09:00 (UTC)',
  posts_in_trial: 4,
  posts_this_month: 4,
  posts_over_free: 0,
  free_posts_per_month: PLANS.free.postsPerMonth,
  posts_to_drafts: 0,
  posts_to_drafts_over_cap: 0,
  posts_to_drafts_paused: 0,
  posts_kept_after_trial: 0,
  founding_offer_active: false,
}
const notice = (accounts: number) => ({
  ...base,
  accounts,
  accounts_over_free: Math.max(0, accounts - PLANS.free.accounts),
  ...planFitFacts(accounts, 'builder'),
})

/** One email rendered for an English and a Spanish reader, tags stripped. */
const render = (template: string, props: Record<string, unknown>) => ({
  en: text(renderLiquid(template, props, 'en')),
  es: text(renderLiquid(template, props, 'es')),
  enRaw: renderLiquid(template, props, 'en'),
  esRaw: renderLiquid(template, props, 'es'),
})

describe('trial-ending email, rendered', () => {
  it('7 accounts on Pro: names Business, its price and what Pro would pause, and opens Business', () => {
    const r = render(proTrialEnding.html, notice(7))
    expect(r.en).toContain(
      `you have 7 accounts connected. Pro covers ${PLANS.builder.accounts}, so Business (${PLANS.business.accounts} accounts, $${PLANS.business.monthlyUsd}/month) keeps all of them posting after your trial. On Pro, your 2 newest accounts would pause.`
    )
    expect(r.es).toContain(
      `tienes 7 cuentas conectadas. Pro cubre ${PLANS.builder.accounts}, así que Business (${PLANS.business.accounts} cuentas, ${PLANS.business.monthlyUsd} $/mes) mantiene todas publicando después de tu prueba. En Pro, tus 2 cuentas más recientes se pausarían.`
    )
    // What Free does if they do not pay: the newest above Free's 2 pause.
    expect(r.en).toContain(
      'On Free, your 5 newest accounts are paused: they stay connected but stop publishing until you upgrade or choose which 2 stay active.'
    )
    expect(r.es).toContain('En el plan Free, tus 5 cuentas más recientes se pausan')
    expect(r.en).toContain('Move to Business')
    expect(r.es).toContain('Pasar a Business')
    for (const raw of [r.enRaw, r.esRaw]) {
      expect(raw).toContain('/pricing?start=business')
      expect(raw).not.toContain('start=pro')
      expect(raw).not.toContain('builder')
      expect(raw).not.toContain('—')
      expect(raw).not.toMatch(/{[{%]/)
    }
  })

  it('5 accounts on Pro: today\'s copy, "Keep Pro", no plan-fit line', () => {
    const r = render(proTrialEnding.html, notice(5))
    expect(r.en).toContain('Keep Pro')
    expect(r.es).toContain('Mantener Pro')
    expect(r.enRaw).toContain('/pricing?start=pro')
    expect(r.esRaw).toContain('/es/pricing?start=pro')
    expect(r.en).not.toContain('covers')
    expect(r.es).not.toContain('cubre')
  })

  it('an event from before the plan-fit props keeps the trial-plan copy', () => {
    const r = render(proTrialEnding.html, { ...base, accounts: 3, accounts_over_free: 1 })
    expect(r.en).toContain('Keep Pro')
    expect(r.enRaw).toContain('/pricing?start=pro')
    expect(r.en).not.toContain('covers')
  })

  it("above Agency's 100, says the extra accounts are billed", () => {
    const r = render(proTrialEnding.html, notice(101))
    expect(r.en).toContain(
      `Agency (100 accounts, $${PLANS.agency.monthlyUsd}/month, plus $${PLANS.agency.extraAccountMonthlyUsd}/month for each account above 100)`
    )
    expect(r.es).toContain(
      `Agency (100 cuentas, ${PLANS.agency.monthlyUsd} $/mes, más ${PLANS.agency.extraAccountMonthlyUsd} $/mes por cada cuenta por encima de 100)`
    )
  })

  it('the plain-text twin reads the same', () => {
    const plain = renderLiquid(proTrialEnding.text, notice(7), 'en')
    expect(plain).toContain('Pro covers 5, so Business (10 accounts, $29/month) keeps all of them posting after your trial.')
    expect(plain).toContain('/pricing?start=business')
  })
})

describe('trial-ending update email, rendered', () => {
  it('names the plan that fits, with the count, and moves the button to it', () => {
    const r = render(proTrialEndingUpdate.html, notice(7))
    expect(r.en).toContain(
      'You have 7 accounts connected. Pro covers 5, so Business (10 accounts, $29/month) keeps all of them posting'
    )
    expect(r.es).toContain(
      'Tienes 7 cuentas conectadas. Pro cubre 5, así que Business (10 cuentas, 29 $/mes) mantiene todas publicando'
    )
    expect(r.en).toContain('Move to Business and nothing pauses or moves.')
    expect(r.es).toContain('Pasa a Business y no se pausa ni se mueve nada.')
    expect(r.enRaw).toContain('/pricing?start=business')
  })

  it('keeps "Keep Pro" when Pro holds them', () => {
    const r = render(proTrialEndingUpdate.html, notice(4))
    expect(r.en).toContain('Keep Pro and nothing pauses or moves.')
    expect(r.es).toContain('Mantén Pro y no se pausa ni se mueve nada.')
    expect(r.es).not.toContain('cubre')
  })
})

describe('trial-ended email, rendered', () => {
  const ended = (accounts: number, paused: number) => ({
    ...base,
    accounts,
    accounts_paused: paused,
    posts_moved_to_drafts: 0,
    posts_moved_over_cap: 0,
    posts_moved_paused: 0,
    founding_offer_ended: false,
    ...planFitFacts(accounts, 'builder'),
  })

  it('7 accounts: Business is the plan that brings them all back, and reactivates on Business', () => {
    const r = render(proTrialEnded.html, ended(7, 5))
    expect(r.en).toContain(
      'You have 7 accounts connected. Pro covers 5, so Business (10 accounts, $29/month) is the plan that brings all of them back. On Pro, your 2 newest accounts would stay paused.'
    )
    expect(r.es).toContain(
      'Tienes 7 cuentas conectadas. Pro cubre 5, así que Business (10 cuentas, 29 $/mes) es el plan que las vuelve a activar todas. En Pro, tus 2 cuentas más recientes seguirían en pausa.'
    )
    expect(r.en).toContain('Upgrade to Business and everything comes back as it was')
    expect(r.es).toContain('Pasa a Business y todo vuelve a estar como antes')
    expect(r.enRaw).toContain('/pricing?start=business')
  })

  it('3 accounts: reactivates on Pro, with no plan-fit line', () => {
    const r = render(proTrialEnded.html, ended(3, 1))
    expect(r.en).toContain('Upgrade to Pro and everything comes back as it was')
    expect(r.enRaw).toContain('/pricing?start=pro')
    expect(r.en).not.toContain('covers')
  })
})
