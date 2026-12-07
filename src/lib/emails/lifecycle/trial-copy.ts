import { PAID_PLANS, PAID_PLAN_NAMES, PLANS, publicPlanId, type PaidPlan } from '../../billing/entitlements'
import { usd } from '../../billing/plan-copy-vars'
import { plural, type Locale } from './blocks'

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
 * Business is …". `proDetail: false` drops Pro's "for 5 accounts, …" where
 * the line above already listed what Pro adds.
 */
export function planPricesLine(locale: Locale, opts: { proDetail?: boolean } = {}): string {
  const detail = opts.proDetail !== false
  const [first, ...rest] = PAID_PLANS
  const p = (plan: PaidPlan) => PLANS[plan]
  if (locale === 'es') {
    const others = rest.map(
      (plan) =>
        `${PAID_PLAN_NAMES[plan]} ${money('es', p(plan).monthlyUsd)} al mes (${money('es', p(plan).yearlyUsd)} al año) por ${p(plan).accounts}`
    )
    return (
      `${PAID_PLAN_NAMES[first]} cuesta ${money('es', p(first).monthlyUsd)} al mes (${money('es', p(first).yearlyUsd)} al año)${detail ? ` por ${p(first).accounts} cuentas, posts ilimitados y analíticas` : ''}. ` +
      `${others.slice(0, -1).join(', ')} y ${others[others.length - 1]} cuentas.`
    )
  }
  const others = rest.map(
    (plan) =>
      `${PAID_PLAN_NAMES[plan]} ${money('en', p(plan).monthlyUsd)} a month (${money('en', p(plan).yearlyUsd)} a year) for ${p(plan).accounts}`
  )
  return (
    `${PAID_PLAN_NAMES[first]} is ${money('en', p(first).monthlyUsd)} a month (${money('en', p(first).yearlyUsd)} a year)${detail ? ` for ${p(first).accounts} accounts, unlimited posts and analytics` : ''}. ` +
    `${others.slice(0, -1).join(', ')} and ${others[others.length - 1]} accounts.`
  )
}

/**
 * One plan's first year with the founding offer, as a line: "<strong>Pro:
 * $7.50/month</strong>, $90 for the first year. Up to 5
 * accounts."
 */
export function firstYearLine(locale: Locale, plan: PaidPlan): string {
  const p = PLANS[plan]
  const year = firstYearUsd(plan)
  return locale === 'es'
    ? `<strong>${PAID_PLAN_NAMES[plan]}: ${money('es', year / 12)}/mes</strong>, ${money('es', year)} el primer año. Hasta ${p.accounts} cuentas.`
    : `<strong>${PAID_PLAN_NAMES[plan]}: ${money('en', year / 12)}/month</strong>, ${money('en', year)} for the first year. Up to ${p.accounts} accounts.`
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

/**
 * Why queued posts go back to drafts, after the count: one reason as a
 * clause, two as a split ("12 over Free's 10 posts a month and 10 on accounts
 * that pause"). A split that repeats the total ("10: 10 because…") reads as
 * noise, so it only appears when both reasons apply. `when` is the notice
 * (accounts that will pause) or the drop (accounts now paused).
 */
export function draftReasons(
  locale: Locale,
  n: string,
  cap: string,
  paused: string,
  when: 'notice' | 'drop'
): string {
  const free = PLANS.free.postsPerMonth
  const onPaused =
    locale === 'es'
      ? when === 'notice' ? 'en cuentas que se pausan' : 'en cuentas en pausa'
      : when === 'notice' ? 'on accounts that pause' : 'on paused accounts'
  const both =
    locale === 'es'
      ? `: {{ ${cap} }} por superar los ${free} posts al mes del plan Free y {{ ${paused} }} por estar ${onPaused}`
      : `: {{ ${cap} }} over Free's ${free} posts a month and {{ ${paused} }} ${onPaused}`
  const capOnly =
    locale === 'es'
      ? ` por superar los ${free} posts al mes del plan Free`
      : ` because {% if ${n} == 1 %}it goes{% else %}they go{% endif %} over Free's ${free} posts a month`
  const pausedOnly =
    locale === 'es'
      ? ` por estar ${onPaused}`
      : ` because {% if ${n} == 1 %}it is{% else %}they are{% endif %} ${onPaused}`
  return `{% if ${cap} > 0 and ${paused} > 0 %}${both}{% elsif ${cap} > 0 %}${capOnly}{% elsif ${paused} > 0 %}${pausedOnly}{% endif %}`
}

/**
 * Exactly what the drop to Free does to this reader's queue: how many
 * scheduled posts go back to draft, why, and how many stay. From
 * `planFreePostHold` (`posts_to_drafts*`, `posts_kept_after_trial` on
 * `pro_trial_ending`). Left out when nothing moves. The count is bold: it is
 * the one number in the email that costs the reader something.
 */
export function postsToDraftsLine(locale: Locale, P: string, wrap: (s: string) => string = (s) => s): string {
  const n = `${P}.posts_to_drafts`
  const kept = `${P}.posts_kept_after_trial`
  // To the minute, on the reader's clock. "When your trial ends", not "On":
  // the hourly sweep cuts the queue within the hour after, never before.
  const date = `{{ ${P}.trial_end_at_${locale} }}`
  const why = draftReasons(locale, n, `${P}.posts_to_drafts_over_cap`, `${P}.posts_to_drafts_paused`, 'notice')
  const body =
    locale === 'es'
      ? `Cuando tu prueba termine el ${date}, <strong>{% if ${n} == 1 %}1 de tus posts programados vuelve{% else %}{{ ${n} }} de tus posts programados vuelven{% endif %} a borradores</strong>${why}. ` +
        `Conservan el texto, los archivos y la hora.{% if ${kept} > 0 %} {% if ${kept} == 1 %}1 sigue programado{% else %}{{ ${kept} }} siguen programados{% endif %}.{% endif %} ` +
        `Si mejoras el plan antes, no se mueve ninguno; si lo mejoras después, los que aún no han pasado vuelven a programarse.`
      : `When your trial ends on ${date}, <strong>{% if ${n} == 1 %}1 of your scheduled posts goes{% else %}{{ ${n} }} of your scheduled posts go{% endif %} back to drafts</strong>${why}. ` +
        `They keep their text, media and time.{% if ${kept} > 0 %} {{ ${kept} }} stay scheduled.{% endif %} ` +
        `Upgrade before then and none of them move; upgrade later and the ones still ahead go back on schedule.`
  return `{% if ${n} > 0 %}${wrap(body)}{% endif %}`
}

/**
 * Which accounts Free pauses at the end, in bold, from `accounts_over_free`
 * on the notice and its update. Empty when none.
 */
export function pausedOnFreeLine(locale: Locale, P: string, wrap: (s: string) => string = (s) => s): string {
  const n = `${P}.accounts_over_free`
  const keep = PLANS.free.accounts
  // Named (`freeAccountSplitFacts`, since 2026-11-14): which pause, which stay and why.
  const named =
    locale === 'es'
      ? `En el plan Free, <strong>${plural(n, 'se pausa', 'se pausan')} {{ ${P}.paused_accounts_es }}</strong>: ${plural(n, 'sigue conectada pero deja', 'siguen conectadas pero dejan')} de publicar hasta que mejores el plan o elijas qué ${keep} siguen activas. ${plural(`${P}.kept_accounts`, 'Sigue activa', 'Siguen activas')} {{ ${P}.kept_accounts_es }}${keptReason('es', P, 'present')}.`
      : `On Free, <strong>{{ ${P}.paused_accounts_en }} ${plural(n, 'pauses', 'pause')}</strong>: ${plural(n, 'it stays connected but stops', 'they stay connected but stop')} publishing until you upgrade or choose which ${keep} stay active. {{ ${P}.kept_accounts_en }} ${plural(`${P}.kept_accounts`, 'stays', 'stay')} active${keptReason('en', P, 'present')}.`
  // An event from before the names: the old count-only line.
  const counted =
    locale === 'es'
      ? `En el plan Free, <strong>${plural(n, 'tu cuenta más reciente se pausa', `tus {{ ${n} }} cuentas más recientes se pausan`)}</strong>: ${plural(n, 'sigue conectada pero deja', 'siguen conectadas pero dejan')} de publicar hasta que mejores el plan o elijas qué ${keep} siguen activas.`
      : `On Free, <strong>${plural(n, 'your newest account is paused', `your {{ ${n} }} newest accounts are paused`)}</strong>: ${plural(n, 'it stays connected but stops', 'they stay connected but stop')} publishing until you upgrade or choose which ${keep} stay active.`
  return `{% if ${n} > 0 %}{% if ${P}.paused_accounts_en != blank %}${wrap(named)}{% else %}${wrap(counted)}{% endif %}{% endif %}`
}

/**
 * Why Free keeps the accounts it keeps (`accountsInKeepOrder`): the ones
 * posted to most in the last `account_use_days`, or, when none was used, the
 * first connected. Starts with ", " so it follows the list of kept accounts.
 * `present` for the notice ("you post to"), `past` once it happened.
 */
export function keptReason(locale: Locale, P: string, tense: 'present' | 'past'): string {
  const k = `${P}.kept_accounts`
  const days = `{{ ${P}.account_use_days }}`
  const byUse =
    locale === 'es'
      ? `, ${plural(k, 'la que más', `las {{ ${k} }} que más`)} ${tense === 'present' ? 'usas' : 'usaste'} en los últimos ${days} días`
      : `, ${plural(k, 'the one you', `the {{ ${k} }} you`)} ${tense === 'present' ? 'post to most' : 'posted to most'} in the last ${days} days`
  const byAge =
    locale === 'es'
      ? `, ${plural(k, 'la primera que conectaste', `las {{ ${k} }} primeras que conectaste`)}`
      : `, ${plural(k, 'the first you connected', `the first {{ ${k} }} you connected`)}`
  return `{% if ${P}.kept_accounts > 0 %}{% if ${P}.kept_by_use %}${byUse}{% else %}${byAge}{% endif %}{% endif %}`
}

/** A line's plain-text twin: `<strong>` and `<br />` go. */
export const plainText = (html: string) => html.replace(/<br \/>/g, '\n').replace(/<[^>]+>/g, '')

/**
 * The trial's plan does not hold every connected account (`fits_trial_plan`
 * false, from `planFitFacts` in the sweep). `== false`, so an event without
 * the property keeps the trial-plan copy.
 */
export const outgrowsTrialPlan = (P: string) => `${P}.fits_trial_plan == false`

/** The plan the email pitches: the recommended one when the trial's is too small, else the trial's. */
export const pitchedPlan = (P: string, field: 'name' | 'id') => {
  const [rec, trial] = field === 'name' ? ['recommended_plan', 'trial_plan_name'] : ['recommended_plan_id', 'trial_plan_id']
  return `{% if ${outgrowsTrialPlan(P)} %}{{ ${P}.${rec} }}{% else %}{{ ${P}.${trial} }}{% endif %}`
}

/**
 * "You have 7 accounts connected. Pro covers 5, so Business (10 accounts,
 * $29/month) keeps all of them posting after your trial. On Pro, your 2
 * newest accounts would pause." Only when the trial's plan is too small;
 * every figure is an event property the sweep took from `plans.json`. The
 * last sentence is what `enforcePlanAccountLimit` does on any plan below the
 * count: the newest accounts above its limit pause. Agency is the one plan
 * that bills accounts above its own instead, which the price says.
 * `when` is the notice (before the end) or the drop (after it, when the
 * accounts are already paused on Free). The trial-ending email's usage line
 * already gives the count, so it leaves the first sentence out (`withCount`).
 */
export function planFitLine(
  locale: Locale,
  P: string,
  when: 'notice' | 'drop',
  wrap: (s: string) => string = (s) => s,
  /** False where the line above already said how many accounts are connected. */
  withCount = true
): string {
  const n = `${P}.accounts_connected`
  const over = `${P}.accounts_over_trial_plan`
  const rec = `{{ ${P}.recommended_plan }}`
  const trial = `{{ ${P}.trial_plan_name }}`
  const recAccounts = `{{ ${P}.recommended_plan_accounts }}`
  const extra = PLANS.agency.extraAccountMonthlyUsd
  const beyond = `{% if ${n} > ${P}.recommended_plan_accounts %}`
  const body =
    locale === 'es'
      ? `${withCount ? `Tienes {{ ${n} }} cuentas conectadas. ` : ''}${trial} cubre {{ ${P}.trial_plan_accounts }}, así que ${rec} (${recAccounts} cuentas, {{ ${P}.recommended_plan_price_monthly }} $/mes` +
        `${beyond}, más ${money('es', extra)}/mes por cada cuenta por encima de ${recAccounts}{% endif %}) ` +
        (when === 'notice'
          ? `mantiene todas publicando después de tu prueba. En ${trial}, ${plural(over, 'tu cuenta más reciente se pausaría', `tus {{ ${over} }} cuentas más recientes se pausarían`)}.`
          : `es el plan que las vuelve a activar todas. En ${trial}, ${plural(over, 'tu cuenta más reciente seguiría en pausa', `tus {{ ${over} }} cuentas más recientes seguirían en pausa`)}.`)
      : `${withCount ? `You have {{ ${n} }} accounts connected. ` : ''}${trial} covers {{ ${P}.trial_plan_accounts }}, so ${rec} (${recAccounts} accounts, \${{ ${P}.recommended_plan_price_monthly }}/month` +
        `${beyond}, plus ${money('en', extra)}/month for each account above ${recAccounts}{% endif %}) ` +
        (when === 'notice'
          ? `keeps all of them posting after your trial. On ${trial}, ${plural(over, 'your newest account would pause', `your {{ ${over} }} newest accounts would pause`)}.`
          : `is the plan that brings all of them back. On ${trial}, ${plural(over, 'your newest account would stay paused', `your {{ ${over} }} newest accounts would stay paused`)}.`)
  return `{% if ${outgrowsTrialPlan(P)} %}${wrap(body)}{% endif %}`
}

/** "a, b and c" / "a, b y c". */
function listJoin(locale: Locale, items: string[]): string {
  if (items.length < 2) return items.join('')
  return `${items.slice(0, -1).join(', ')} ${locale === 'es' ? 'y' : 'and'} ${items[items.length - 1]}`
}

/**
 * What Free keeps and what Pro adds on top (decided 2026-11-10, #2641), as
 * two lists, so the day-5 email answers "what do I lose" and "what would I
 * pay for" side by side. Every item comes from `PLANS`: a Pro entitlement
 * Free lacks is named, one both share is not. `freePosts` is the Liquid for
 * Free's monthly posts (the event carries it).
 */
export function freeKeepsProAddsItems(locale: Locale, freePosts: string): { keeps: string[]; adds: string[] } {
  const f = PLANS.free
  const p = PLANS.builder
  const es = locale === 'es'
  const keeps: string[] = [
    es ? `${f.accounts} cuentas` : `${f.accounts} accounts`,
    es ? `${freePosts} posts al mes` : `${freePosts} posts a month`,
  ]
  if (f.scheduleAheadDays) keeps.push(es ? `programar hasta ${f.scheduleAheadDays} días antes` : `scheduling up to ${f.scheduleAheadDays} days ahead`)
  if (f.routines === null) keeps.push(es ? 'Autopilot con todas las rutinas que quieras' : 'Autopilot with as many routines as you like')
  const adds: string[] = []
  if (p.accounts > f.accounts) adds.push(es ? `${p.accounts} cuentas` : `${p.accounts} accounts`)
  if (p.postsPerMonth === null && f.postsPerMonth !== null) adds.push(es ? 'posts ilimitados' : 'unlimited posts')
  if (p.analytics && !f.analytics) adds.push(es ? 'analíticas de cada post' : 'analytics on every post')
  if (p.comments && !f.comments) adds.push(es ? 'comentarios (leerlos, responderlos y un primer comentario)' : 'comments (read them, reply, and add a first comment)')
  if (p.recurring && !f.recurring) adds.push(es ? 'posts recurrentes' : 'recurring posts')
  if (p.scheduleAheadDays === null && f.scheduleAheadDays !== null) adds.push(es ? 'programar sin límite de fecha' : 'scheduling as far ahead as you want')
  if (p.workspaces === null && f.workspaces !== null) adds.push(es ? 'espacios de trabajo ilimitados' : 'unlimited workspaces')
  if (p.teammates && !f.teammates) adds.push(es ? 'compañeros sin coste extra' : 'teammates at no extra cost')
  return { keeps, adds }
}

/**
 * What stops when a trial drops to Free, for the trial-ended email: only the
 * Pro features Free does not have (`PLANS`), in the reader's language.
 */
export function stoppedOnFreeItems(locale: Locale): string[] {
  const f = PLANS.free
  const p = PLANS.builder
  const es = locale === 'es'
  const items: string[] = []
  if (p.postsPerMonth === null && f.postsPerMonth !== null) {
    items.push(es ? `Posts ilimitados: ahora son ${f.postsPerMonth} al mes` : `Unlimited posts: now ${f.postsPerMonth} a month`)
  }
  if (p.analytics && !f.analytics) items.push(es ? 'Analíticas de cada post' : 'Analytics on every post')
  if (p.comments && !f.comments) items.push(es ? 'Comentarios: leerlos, responderlos y un primer comentario' : 'Comments: reading, replying and a first comment')
  if (p.recurring && !f.recurring) items.push(es ? 'Posts recurrentes' : 'Recurring posts')
  return items
}

/** The yearly plan's saving over twelve monthly payments, in percent (`plans.json`). */
export const YEARLY_SAVE_PERCENT = PLANS.yearlyDiscountPercent

/**
 * A paid plan's list price as Liquid, picked by its public id (`idExpr`, an
 * event property such as `trial_plan_id`): one branch per paid plan, every
 * figure from `PLANS`.
 */
export function priceByPlanId(locale: Locale, idExpr: string, interval: 'month' | 'year'): string {
  const branches = PAID_PLANS.map((plan, i) => {
    const amount = interval === 'month' ? PLANS[plan].monthlyUsd : PLANS[plan].yearlyUsd
    return `{% ${i === 0 ? 'if' : 'elsif'} ${idExpr} == '${publicPlanId(plan)}' %}${money(locale, amount)}`
  })
  return `${branches.join('')}{% endif %}`
}

/** The list price of the plan the email pitches ({@link pitchedPlan}), monthly or yearly. */
export const pitchedPrice = (locale: Locale, P: string, interval: 'month' | 'year') =>
  `{% if ${outgrowsTrialPlan(P)} %}${priceByPlanId(locale, `${P}.recommended_plan_id`, interval)}` +
  `{% else %}${priceByPlanId(locale, `${P}.trial_plan_id`, interval)}{% endif %}`

/** "or $180/year, save 20%": the link to the pitched plan's yearly Checkout. */
export const yearlyLinkLabel = (locale: Locale, P: string) =>
  locale === 'es'
    ? `o ${pitchedPrice('es', P, 'year')} al año, ahorras un ${YEARLY_SAVE_PERCENT}%`
    : `or ${pitchedPrice('en', P, 'year')}/year, save ${YEARLY_SAVE_PERCENT}%`

/** The line under Free's list: nothing they made goes anywhere. */
export const FREE_KEEPS_CONTENT = {
  en: 'Your drafts, posts and media stay where they are.',
  es: 'Tus borradores, posts y archivos se quedan donde están.',
}

/** {@link freeKeepsProAddsItems} as two sentences. */
export function freeKeepsProAddsLines(locale: Locale, freePosts: string): { keeps: string; adds: string } {
  const { keeps, adds } = freeKeepsProAddsItems(locale, freePosts)
  const pro = PAID_PLAN_NAMES.builder
  return locale === 'es'
    ? {
        keeps: `El plan Free mantiene ${listJoin('es', keeps)}. ${FREE_KEEPS_CONTENT.es}`,
        adds: `<strong>${pro} añade</strong> ${listJoin('es', adds)}.`,
      }
    : {
        keeps: `Free keeps ${listJoin('en', keeps)}. ${FREE_KEEPS_CONTENT.en}`,
        adds: `<strong>${pro} adds</strong> ${listJoin('en', adds)}.`,
      }
}
