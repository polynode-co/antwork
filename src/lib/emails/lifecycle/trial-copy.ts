import { PAID_PLANS, PAID_PLAN_NAMES, PLANS, type PaidPlan } from '../../billing/entitlements'
import { usd } from '../../billing/plan-copy-vars'
import type { Locale } from './blocks'

/**
 * Copy the trial and founding-offer emails share, every figure from `PLANS`.
 */

/** The founding offer's discount on a yearly plan's first year, in percent. */
export const OFFER_PERCENT = PLANS.foundingOffer.percentOff

/** A yearly plan's first year with the founding offer. */
export const firstYearUsd = (plan: PaidPlan) => (PLANS[plan].yearlyUsd * (100 - OFFER_PERCENT)) / 100

/** A dollar amount in the reader's language: Spanish writes the decimal with a comma, after the figure. */
export function money(locale: Locale, amount: number): string {
  return locale === 'es' ? `${usd(amount).replace('.', ',')} $` : `$${usd(amount)}`
}

/**
 * Every paid plan's list price in one sentence, smallest first: "Pro is $19
 * a month ($180 a year) for 5 accounts, unlimited posts and analytics.
 * Business is …".
 */
export function planPricesLine(locale: Locale): string {
  const [first, ...rest] = PAID_PLANS
  const p = (plan: PaidPlan) => PLANS[plan]
  if (locale === 'es') {
    const others = rest.map(
      (plan) =>
        `${PAID_PLAN_NAMES[plan]} ${money('es', p(plan).monthlyUsd)} al mes (${money('es', p(plan).yearlyUsd)} al año) por ${p(plan).accounts}`
    )
    return (
      `${PAID_PLAN_NAMES[first]} cuesta ${money('es', p(first).monthlyUsd)} al mes (${money('es', p(first).yearlyUsd)} al año) por ${p(first).accounts} cuentas, posts ilimitados y analíticas. ` +
      `${others.slice(0, -1).join(', ')} y ${others[others.length - 1]} cuentas.`
    )
  }
  const others = rest.map(
    (plan) =>
      `${PAID_PLAN_NAMES[plan]} ${money('en', p(plan).monthlyUsd)} a month (${money('en', p(plan).yearlyUsd)} a year) for ${p(plan).accounts}`
  )
  return (
    `${PAID_PLAN_NAMES[first]} is ${money('en', p(first).monthlyUsd)} a month (${money('en', p(first).yearlyUsd)} a year) for ${p(first).accounts} accounts, unlimited posts and analytics. ` +
    `${others.slice(0, -1).join(', ')} and ${others[others.length - 1]} accounts.`
  )
}

/**
 * One plan's first year with the founding offer, as a line: "<strong>Pro:
 * $7.50/month</strong>, $90 for the first year (then $180 a year). Up to 5
 * accounts."
 */
export function firstYearLine(locale: Locale, plan: PaidPlan): string {
  const p = PLANS[plan]
  const year = firstYearUsd(plan)
  return locale === 'es'
    ? `<strong>${PAID_PLAN_NAMES[plan]}: ${money('es', year / 12)}/mes</strong>, ${money('es', year)} el primer año (después ${money('es', p.yearlyUsd)} al año). Hasta ${p.accounts} cuentas.`
    : `<strong>${PAID_PLAN_NAMES[plan]}: ${money('en', year / 12)}/month</strong>, ${money('en', year)} for the first year (then ${money('en', p.yearlyUsd)} a year). Up to ${p.accounts} accounts.`
}

/**
 * The warning about posts that would not go out: only when the sweep counted
 * some (`scheduled_on_paused`, posts scheduled after the trial's end on the
 * accounts Free pauses). `P` is the event-properties path; the date is the
 * trial's end in the reader's language (`trial_ends_on_en` / `_es`).
 * `wrap` puts the sentence in its paragraph inside the condition, so an email
 * without it carries no empty paragraph.
 */
export function scheduledOnPausedLine(locale: Locale, P: string, wrap: (s: string) => string = (s) => s): string {
  const n = `${P}.scheduled_on_paused`
  const date = `{{ ${P}.trial_ends_on_${locale} }}`
  const keep = PLANS.free.accounts
  const body =
    locale === 'es'
      ? `{% if ${n} == 1 %}1 post programado después del ${date} está en una cuenta que se pausará, así que no se publicará{% else %}{{ ${n} }} posts programados después del ${date} están en cuentas que se pausarán, así que no se publicarán{% endif %} a menos que mejores el plan o elijas qué ${keep} cuentas siguen activas.`
      : `{% if ${n} == 1 %}1 scheduled post after ${date} is on an account that will pause, so it won't go out{% else %}{{ ${n} }} scheduled posts after ${date} are on accounts that will pause, so they won't go out{% endif %} unless you upgrade or choose which ${keep} accounts stay active.`
  return `{% if ${n} > 0 %}${wrap(body)}{% endif %}`
}

/** A line's plain-text twin: `<strong>` and `<br />` go. */
export const plainText = (html: string) => html.replace(/<br \/>/g, '\n').replace(/<[^>]+>/g, '')
