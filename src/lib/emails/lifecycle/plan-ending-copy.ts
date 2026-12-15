import { PAID_PLANS, PLANS, type PaidPlan } from '../../billing/entitlements'
import { plural, type Locale } from './blocks'
import { withUtm } from './shell'
import { draftReasons } from './trial-copy'

/**
 * Copy the three cancellation emails share (`plan-cancel-confirmed.ts`,
 * `plan-ending.ts`, `plan-ended.ts`), every figure from `PLANS`. Their
 * events come from `billing/subscription-cancel-notices.ts`.
 */

/** The event's properties. */
export const P = 'event.properties'

/** The plan, as the event names it ("Pro", "Business"). */
export const PLAN = `{{ ${P}.plan_name }}`

/**
 * The plan page, where the plan box's one action is "Keep <plan>" while a
 * cancellation waits (`keepCurrentPlan`). Not an action in the link itself:
 * mail scanners open every link, and a GET that renewed a plan would renew
 * it for them.
 */
export function keepPlanLink(locale: Locale, utm: { campaign: string; content: string }): string {
  return withUtm(`https://antwork.io${locale === 'es' ? '/es' : ''}/billing`, utm)
}

/**
 * What a paid plan has that Free does not, one item each, for one plan. The
 * accounts are left out: the emails say which accounts pause, by name.
 */
export function planOnlyItems(locale: Locale, plan: PaidPlan): string[] {
  const f = PLANS.free
  const p = PLANS[plan]
  const es = locale === 'es'
  const items: string[] = []
  if (p.postsPerMonth === null && f.postsPerMonth !== null) {
    items.push(es ? `posts ilimitados (el plan Free son ${f.postsPerMonth} al mes)` : `unlimited posts (Free is ${f.postsPerMonth} a month)`)
  }
  if (p.analytics && !f.analytics) items.push(es ? 'analíticas de cada post' : 'analytics on every post')
  if (p.comments && !f.comments) {
    items.push(es ? 'comentarios (leerlos, responderlos y un primer comentario)' : 'comments (read them, reply, and add a first comment)')
  }
  if (p.recurring && !f.recurring) items.push(es ? 'posts recurrentes' : 'recurring posts')
  if (p.scheduleAheadDays === null && f.scheduleAheadDays !== null) {
    items.push(es ? `programar sin límite de fecha (el plan Free, hasta ${f.scheduleAheadDays} días)` : `scheduling as far ahead as you want (Free is ${f.scheduleAheadDays} days)`)
  }
  if (p.workspaces === null && f.workspaces !== null) {
    items.push(es ? `espacios de trabajo ilimitados (el plan Free, ${f.workspaces})` : `unlimited workspaces (Free has ${f.workspaces})`)
  }
  if (p.teammates && !f.teammates) items.push(es ? 'compañeros de equipo' : 'teammates')
  if (p.webhooks && !f.webhooks) items.push(es ? 'webhooks' : 'webhooks')
  if (p.mediaStorageGb > f.mediaStorageGb) {
    items.push(es ? `${p.mediaStorageGb} GB de archivos (el plan Free, ${f.mediaStorageGb} GB)` : `${p.mediaStorageGb} GB of media (Free has ${f.mediaStorageGb} GB)`)
  }
  if (p.features.approvals && !f.features.approvals) items.push(es ? 'aprobaciones' : 'approvals')
  if (p.features.clientLinks && !f.features.clientLinks) items.push(es ? 'enlaces para clientes' : 'client links')
  if (p.features.roles && !f.features.roles) items.push(es ? 'roles del equipo' : 'team roles')
  if (p.features.reports && !f.features.reports) items.push(es ? 'informes para clientes' : 'client reports')
  if (p.features.allClients && !f.features.allClients) items.push(es ? 'la vista de todos los clientes' : 'the all-clients view')
  return items
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/**
 * {@link planOnlyItems} for the plan on the event, chosen per send: one
 * branch per paid plan, each item through `render`.
 */
export function planOnlyBranch(locale: Locale, render: (item: string) => string): string {
  const [first, ...rest] = PAID_PLANS
  const list = (plan: PaidPlan) => planOnlyItems(locale, plan).map((i) => render(cap(i))).join('')
  return (
    rest.map((plan) => `{% if ${P}.plan == '${plan}' %}${list(plan)}{% else %}`).join('') +
    list(first) +
    rest.map(() => '{% endif %}').join('')
  )
}

/**
 * {@link planOnlyItems} for the plan on the event as one sentence ("Unlimited
 * posts (Free is 10 a month), analytics on every post and teammates"): nine
 * rows of crosses took a phone's whole screen to say what one line does.
 */
export function planOnlySentence(locale: Locale): string {
  const [first, ...rest] = PAID_PLANS
  const and = locale === 'es' ? ' y ' : ' and '
  const line = (plan: PaidPlan) => {
    const items = planOnlyItems(locale, plan)
    const joined = items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')}${and}${items[items.length - 1]}`
    return `${cap(joined)}.`
  }
  return (
    rest.map((plan) => `{% if ${P}.plan == '${plan}' %}${line(plan)}{% else %}`).join('') +
    line(first) +
    rest.map(() => '{% endif %}').join('')
  )
}

/** "Free: 2 accounts and 10 posts a month, at no cost." Spanish leaves the article to the sentence ("al", "en el"). */
export function freePlanLine(locale: Locale): string {
  const f = PLANS.free
  return locale === 'es'
    ? `<strong>plan Free: ${f.accounts} cuentas y ${f.postsPerMonth} posts al mes</strong>, sin coste`
    : `<strong>Free: ${f.accounts} accounts and ${f.postsPerMonth} posts a month</strong>, at no cost`
}

/**
 * Exactly what the end does to this reader's queue (#3399), as a trial's end
 * does it: how many scheduled posts go back to drafts, why (past Free's posts
 * in their month, or on an account that pauses), and that keeping the plan
 * moves none of them. From `planFreePostHold` (`posts_to_drafts*` on
 * `subscription_cancel_scheduled` and `subscription_ending`). `kept` adds how
 * many stay scheduled, for an email that does not say it elsewhere. Empty
 * when nothing moves.
 */
export function postsToDraftsAtEndLine(locale: Locale, wrap: (s: string) => string, { kept }: { kept: boolean }): string {
  const n = `${P}.posts_to_drafts`
  const k = `${P}.scheduled_kept_after_end`
  // To the minute, on the reader's clock: the drop runs when Stripe ends the plan.
  const date = `{{ ${P}.end_at_${locale} }}`
  const why = draftReasons(locale, n, `${P}.posts_to_drafts_over_cap`, `${P}.posts_to_drafts_paused`, 'notice')
  const stay =
    locale === 'es'
      ? `{% if ${k} > 0 %} ${plural(k, '1 sigue programado', `{{ ${k} }} siguen programados`)}.{% endif %}`
      : `{% if ${k} > 0 %} {{ ${k} }} ${plural(k, 'stays', 'stay')} scheduled.{% endif %}`
  const body =
    locale === 'es'
      ? `Cuando tu plan termine el ${date}, <strong>${plural(n, '1 de tus posts programados vuelve', `{{ ${n} }} de tus posts programados vuelven`)} a borradores</strong>${why}. ` +
        `${plural(n, 'Conserva', 'Conservan')} el texto, los archivos y la hora.${kept ? stay : ''} ` +
        `Si mantienes ${PLAN}, no se mueve ninguno; si vuelves a él más tarde, los que aún no han pasado vuelven a programarse.`
      : `When your plan ends on ${date}, <strong>${plural(n, '1 of your scheduled posts goes', `{{ ${n} }} of your scheduled posts go`)} back to drafts</strong>${why}. ` +
        `${plural(n, 'It keeps its', 'They keep their')} text, media and time.${kept ? stay : ''} ` +
        `Keep ${PLAN} and none of them move; come back to it later and the ones still ahead go back on schedule.`
  return `{% if ${n} > 0 %}${wrap(body)}{% endif %}`
}

/**
 * The last 30 days posted more than Free's month allows
 * (`posts_last_30d_over_free`): on Free, new posts past the cap wait for the
 * next month. Empty otherwise.
 */
export function postsOverFreeLine(locale: Locale, wrap: (s: string) => string): string {
  const free = PLANS.free.postsPerMonth
  const n = `${P}.posts_last_30d`
  const body =
    locale === 'es'
      ? `En los últimos 30 días has programado o publicado {{ ${n} }} posts. En el plan Free, cuando llegas a ${free} en un mes, <strong>los nuevos esperan al mes siguiente</strong>.`
      : `You scheduled or published {{ ${n} }} posts in the last 30 days. On Free, once ${free} are scheduled or published in a month, <strong>new ones wait for the next month</strong>.`
  return `{% if ${P}.posts_last_30d_over_free > 0 %}${wrap(body)}{% endif %}`
}
