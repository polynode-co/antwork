import { smallestPlanHolding, trialPlanFit } from '@/lib/billing/billing-link'
import { planFitFacts } from '@/lib/billing/pro-trial-sweep'
import { PAID_PLAN_NAMES, PLANS } from '@/lib/billing/entitlements'
import { proTrialEnding } from '@/lib/emails/lifecycle/pro-trial-ending'
import { proTrialEndingUpdate } from '@/lib/emails/lifecycle/pro-trial-ending-update'
import { proTrialEnded } from '@/lib/emails/lifecycle/pro-trial-ended'
import { renderLiquid, visibleText } from '../utils/liquid'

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

const text = visibleText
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

/**
 * With no offer open, the trial emails lead with what the paid plan adds and
 * put its monthly price on the button, its yearly price and saving on a link
 * beside it; every figure from `plans.json`.
 */
describe('trial emails without an offer: the price and a yearly link', () => {
  const pro = PLANS.builder
  const biz = PLANS.business
  const save = PLANS.yearlyDiscountPercent

  it('ending: "Pro adds", the price on the button, then the yearly link, then "Happy on Free?" with what Free keeps', () => {
    const r = render(proTrialEnding.html, notice(3))
    expect(r.en).toContain(`Keep Pro · $${pro.monthlyUsd}/month`)
    expect(r.es).toContain(`Mantener Pro · ${pro.monthlyUsd} $/mes`)
    expect(r.en).toContain(`or $${pro.yearlyUsd}/year, save ${save}%`)
    expect(r.es).toContain(`o ${pro.yearlyUsd} $ al año, ahorras un ${save}%`)
    const order = ['Pro adds', `Keep Pro · $${pro.monthlyUsd}/month`, `or $${pro.yearlyUsd}/year`, 'Happy on Free?', 'Free keeps']
    const at = order.map((s) => r.en.indexOf(s))
    expect(at.every((n) => n > -1)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
    // The every-plan price line is the offer's; without it the button carries the price.
    expect(r.en).not.toContain('Business $')
    // The monthly button keeps its link and its attribution; the yearly link has its own.
    expect(r.enRaw).toContain('/pricing?start=pro&amp;interval=month')
    expect(r.enRaw).toMatch(/utm_content=pick-plan(?!-)/)
    expect(r.enRaw).toContain('/pricing?start=pro&amp;interval=year')
    expect(r.enRaw).toContain('utm_content=pick-plan-yearly')
    expect(r.esRaw).toContain('/es/pricing?start=pro&amp;interval=year')
  })

  it('ending: prices the plan that holds every account when the trial plan is too small', () => {
    const r = render(proTrialEnding.html, notice(7))
    expect(r.en).toContain(`Move to Business · $${biz.monthlyUsd}/month`)
    expect(r.en).toContain(`or $${biz.yearlyUsd}/year, save ${save}%`)
    expect(r.enRaw).toContain('/pricing?start=business&amp;interval=year')
  })

  it('ending: names the day on the reader\'s clock in the subject, else the UTC day', () => {
    const subject = (props: Record<string, unknown>, locale: 'en' | 'es') => renderLiquid(proTrialEnding.subject, props, locale)
    const props = { ...notice(3), trial_end_on_en: 'November 13', trial_end_on_es: '13 de noviembre', trial_ends_on_en: 'November 12', trial_ends_on_es: '12 de noviembre' }
    expect(subject(props, 'en')).toBe('Your Pro trial ends November 13: keep unlimited posts and analytics')
    expect(subject(props, 'es')).toBe('Tu prueba de Pro termina el 13 de noviembre: conserva posts ilimitados y analíticas')
    expect(subject({ ...props, trial_end_on_en: undefined }, 'en')).toContain('ends November 12:')
  })

  it('ending: the offer variant prices every plan above its one button, and Free keeps rides on "Happy on Free?"', () => {
    const r = render(proTrialEnding.html, { ...notice(3), founding_offer_active: true, offer_percent: PLANS.foundingOffer.percentOff, founding_offer_days_left: 2 })
    expect(r.en.indexOf('Pro adds')).toBeLessThan(r.en.indexOf('Business $'))
    expect(r.en.indexOf('Happy on Free?')).toBeLessThan(r.en.indexOf('Free keeps'))
    expect(r.en).toContain(`Business $${biz.monthlyUsd} a month`)
    expect(r.en).not.toContain('save')
    expect(r.enRaw).not.toContain('pick-plan-yearly')
  })

  it('ending: the plain-text twin carries the price and both links', () => {
    const plain = renderLiquid(proTrialEnding.text, notice(3), 'en')
    expect(plain.indexOf('Pro adds')).toBeLessThan(plain.indexOf('Free keeps'))
    expect(plain).toContain(`Keep Pro · $${pro.monthlyUsd}/month: https://antwork.io/pricing?start=pro&interval=month`)
    expect(plain).toContain(`or $${pro.yearlyUsd}/year, save ${save}%: https://antwork.io/pricing?start=pro&interval=year`)
  })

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

  it('ended: lists what stopped on Free, then the price, with the monthly button and a yearly link', () => {
    const r = render(proTrialEnded.html, ended(2, 0))
    expect(r.en).toContain('What stopped on Free')
    expect(r.es).toContain('Lo que deja de funcionar en Free')
    for (const item of [`Unlimited posts: now ${PLANS.free.postsPerMonth} a month`, 'Analytics on every post', 'Comments', 'Recurring posts']) {
      expect(r.en).toContain(item)
    }
    expect(r.en).toContain(`Pro is $${pro.monthlyUsd} a month, or $${pro.yearlyUsd} a year (save ${save}%).`)
    expect(r.es).toContain(`Pro cuesta ${pro.monthlyUsd} $ al mes, o ${pro.yearlyUsd} $ al año (ahorras un ${save}%).`)
    expect(r.en.indexOf('What stopped on Free')).toBeLessThan(r.en.indexOf('Continue with Pro'))
    expect(r.enRaw).toMatch(/utm_content=upgrade(?!-)/)
    expect(r.enRaw).toContain('/pricing?start=pro&amp;interval=year')
    expect(r.enRaw).toContain('utm_content=upgrade-yearly')
    expect(r.en).toContain(`or $${pro.yearlyUsd}/year, save ${save}%`)
  })

  it('ended: with paused accounts, the price is the plan that brings them back, and the yearly link stays', () => {
    const r = render(proTrialEnded.html, ended(7, 5))
    expect(r.en).toContain(`Business is $${biz.monthlyUsd} a month, or $${biz.yearlyUsd} a year (save ${save}%).`)
    expect(r.en).toContain('Reactivate everything')
    // Choosing accounts is a link in the "To change which 2 publish" line, not
    // a second action beside the button.
    expect(proTrialEnded.html).toMatch(/To change which 2 publish:<\/strong>[^{]*<a href="[^"]*utm_content=choose-accounts[^"]*"[^>]*>Choose your accounts &rarr;<\/a>/)
    expect(r.enRaw).toContain('/pricing?start=business&amp;interval=year')
  })

  it('ended: with nothing connected, the ask stays "connect", with no price', () => {
    // The test renderer has no `unless`, which the Free panel uses, so read the branch itself.
    for (const body of [proTrialEnded.html, proTrialEnded.text]) {
      const start = body.indexOf('{% elsif event.properties.accounts != blank and event.properties.accounts == 0 %}')
      const connectBranch = body.slice(start, body.indexOf('{% else %}', start))
      expect(connectBranch).toContain('utm_content=connect')
      expect(connectBranch).not.toContain('What stopped on Free')
      expect(connectBranch).not.toContain('upgrade-yearly')
    }
  })
})
