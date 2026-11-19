import { emailButton, emailHero, emailText } from '../../email-layout'
import { PAID_PLAN_NAMES, PLANS, type PaidPlan } from '../../billing/entitlements'
import { plural, type Locale } from './blocks'
import { bilingualEmail, liquidGreeting, withUtm, type LocalizedEmail } from './shell'
import { OFFER_PERCENT, firstYearUsd, money } from './trial-copy'
import type { LifecycleEmail } from './types'

/**
 * The two notices to the users the plans migration moved (`freeGraceEndsAt`):
 * their unlimited posts end and Free's posts a month apply. `free_grace_ending`
 * comes about 3 days before, `free_grace_ending_today` on the day
 * (`free-grace-ending-today.ts`)
 * (`sweepFreeGrace`, `billing/pro-trial-sweep.ts`). Both go to every such
 * user, active or not, so every number is optional: someone who published
 * nothing and has nothing queued reads only what changes and the offer.
 *
 * What the copy promises is what the code does at the end, which is what a
 * trial's end does (Iker, 2026-11-19): queued posts past Free's posts in their
 * month go back to draft (`holdPostsOverFree`), the rest still publish, and an
 * upgrade puts the held ones back on the schedule (`restoreTrialHeldPosts`).
 */

const P = 'event.properties'
const F = PLANS.free
const OFF = OFFER_PERCENT
/** The two plans these users fit: Free's 2 accounts are all they have connected. */
const OFFER_PLANS: PaidPlan[] = ['builder', 'business']

const when = (cond: string, html: string) => `{% if ${cond} %}${html}{% endif %}`

const OFFER = `${P}.founding_offer_active`
const POSTED = `${P}.posts_last_30d`
const QUEUED = `${P}.scheduled_after_grace`
/** Queued posts the end moves to draft (`posts_to_drafts`, from `planFreePostHold`). */
const HELD = `${P}.posts_to_drafts`
const TOTAL = `${P}.posts_total`
const PAUSED = `${P}.paused_accounts_en`
/** The recommended plan (`planFitFacts`) and its prices, as the reader's language writes money. */
const REC = `{{ ${P}.recommended_plan }}`
const REC_ACCOUNTS = `{{ ${P}.recommended_plan_accounts }}`
const usdEn = (v: string) => `$` + `{{ ${P}.${v} }}`
const usdEs = (v: string) => `{{ ${P}.${v} }} $`

function offerPlans(locale: Locale): string {
  return OFFER_PLANS.map((plan) => {
    const first = money(locale, firstYearUsd(plan))
    const year = money(locale, PLANS[plan].yearlyUsd)
    return locale === 'es'
      ? `${PAID_PLAN_NAMES[plan]}: ${first} el primer año (después ${year} al año)`
      : `${PAID_PLAN_NAMES[plan]}: ${first} for the first year (then ${year} a year)`
  }).join('; ')
}

interface Copy {
  subject: string
  preheader: string
  greeting: string
  lead: string
  postedOver: string
  postedUnder: string
  usage: string
  fit: string
  paused: string
  queuedOver: string
  queuedUnder: string
  offer: string
  noOffer: string
  cta: string
  nothing: string
  reply: string
  reason: string
}

export type Variant = 'ending' | 'today'

const DATE_EN = `{{ ${P}.grace_ends_on_en }}`
const DATE_ES = `{{ ${P}.grace_ends_on_es }}`

const SHARED = {
  en: {
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    usage: `You have been using Antwork since {{ ${P}.using_since_en }}, and you have published ${plural(TOTAL, '1 post', `{{ ${TOTAL} }} posts`)} through it, ${plural(POSTED, '1', `{{ ${POSTED} }}`)} in the last 30 days.`,
    paused: `On Free, {{ ${P}.kept_accounts_en }} ${plural(`${P}.kept_accounts`, 'stays', 'stay')} active and {{ ${PAUSED} }} ${plural(`${P}.accounts_over_free`, 'stays', 'stay')} paused.`,
    postedOver: `That is {{ ${P}.posts_last_30d_over_free }} more posts in the last 30 days than Free allows in a month.`,
    postedUnder: `That fits within Free's ${F.postsPerMonth} a month.`,
    noOffer: `If you want to keep posting without a monthly limit, Pro is ${money('en', PLANS.builder.monthlyUsd)} a month.`,
    cta: 'Keep unlimited posts',
    nothing: `If ${F.postsPerMonth} posts a month is enough for you, there is nothing to do. Your account and your ${F.accounts} accounts stay as they are.`,
    reply: 'Questions, or not sure what fits? Reply, I read every one.',
    reason: `You get this because your account kept unlimited posts after our pricing change, and that ends on ${DATE_EN}.`,
  },
  es: {
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    usage: `Usas Antwork desde {{ ${P}.using_since_es }}, y has publicado ${plural(TOTAL, '1 post', `{{ ${TOTAL} }} posts`)} con él, ${plural(POSTED, '1', `{{ ${POSTED} }}`)} en los últimos 30 días.`,
    paused: `En el plan Free, {{ ${P}.kept_accounts_es }} ${plural(`${P}.kept_accounts`, 'sigue', 'siguen')} activa${'{% if '}${P}.kept_accounts > 1 %}s{% endif %} y {{ ${P}.paused_accounts_es }} ${plural(`${P}.accounts_over_free`, 'sigue', 'siguen')} en pausa.`,
    postedOver: `Son {{ ${P}.posts_last_30d_over_free }} posts más en los últimos 30 días de los que el plan Free permite en un mes.`,
    postedUnder: `Eso cabe en los ${F.postsPerMonth} al mes del plan Free.`,
    noOffer: `Si quieres seguir publicando sin límite al mes, Pro cuesta ${money('es', PLANS.builder.monthlyUsd)} al mes.`,
    cta: 'Seguir sin límite de posts',
    nothing: `Si ${F.postsPerMonth} posts al mes te bastan, no tienes que hacer nada. Tu cuenta y tus ${F.accounts} cuentas siguen igual.`,
    reply: '¿Dudas, o no sabes qué te encaja? Responde, leo todos.',
    reason: `Recibes esto porque tu cuenta mantuvo posts ilimitados tras nuestro cambio de precios, y eso termina el ${DATE_ES}.`,
  },
}

const COPY: Record<Variant, Record<Locale, Copy>> = {
  ending: {
    en: {
      ...SHARED.en,
      subject: `Your unlimited posts end on ${DATE_EN}`,
      preheader: `After that, Free is ${F.postsPerMonth} posts a month. Your ${OFF}% off ends the same day.`,
      lead: `A heads-up from me: on ${DATE_EN} your Antwork account moves fully to Free. You keep your ${F.accounts} accounts, and posts go from unlimited to ${F.postsPerMonth} a month.`,
      queuedOver: `You have ${plural(QUEUED, '1 post', `{{ ${QUEUED} }} posts`)} scheduled for after ${DATE_EN}. ${plural(HELD, '1 of them goes', `{{ ${HELD} }} of them go`)} past Free's ${F.postsPerMonth} a month, so on ${DATE_EN} ${plural(HELD, 'it moves', 'they move')} to your drafts. Nothing is deleted: if you upgrade, the ones still ahead go back on the schedule at their original times.`,
      queuedUnder: `You have ${plural(QUEUED, '1 post', `{{ ${QUEUED} }} posts`)} scheduled for after ${DATE_EN}. They fit within Free's ${F.postsPerMonth} a month, so they go out as planned.`,
      fit: `For how you use it, the plan that fits is ${REC}: ${REC_ACCOUNTS} accounts and unlimited posts. It is normally ${usdEn('recommended_plan_price_yearly')} a year, and with your founding offer, which ends the same day, the first year is ${usdEn('recommended_plan_price_first_year')}.`,
      offer: `Your founding offer ends the same day. Until then, any yearly plan is ${OFF}% off for the first year, applied at checkout: ${offerPlans('en')}.`,
    },
    es: {
      ...SHARED.es,
      subject: `Tus posts ilimitados terminan el ${DATE_ES}`,
      preheader: `Después, el plan Free son ${F.postsPerMonth} posts al mes. Tu ${OFF}% de descuento termina el mismo día.`,
      lead: `Un aviso rápido: el ${DATE_ES} tu cuenta de Antwork pasa del todo al plan Free. Mantienes tus ${F.accounts} cuentas, y las publicaciones pasan de ilimitadas a ${F.postsPerMonth} al mes.`,
      queuedOver: `Tienes ${plural(QUEUED, '1 post programado', `{{ ${QUEUED} }} posts programados`)} para después del ${DATE_ES}. ${plural(HELD, '1 de ellos supera', `{{ ${HELD} }} de ellos superan`)} los ${F.postsPerMonth} al mes del plan Free, así que el ${DATE_ES} ${plural(HELD, 'pasa', 'pasan')} a tus borradores. No se borra nada: si mejoras tu plan, los que aún estén por publicarse vuelven a programarse a su hora original.`,
      queuedUnder: `Tienes ${plural(QUEUED, '1 post programado', `{{ ${QUEUED} }} posts programados`)} para después del ${DATE_ES}. Caben en los ${F.postsPerMonth} al mes del plan Free, así que se publican como estaba previsto.`,
      fit: `Para cómo lo usas, el plan que te encaja es ${REC}: ${REC_ACCOUNTS} cuentas y posts ilimitados. Normalmente cuesta ${usdEs('recommended_plan_price_yearly')} al año, y con tu oferta fundadora, que termina el mismo día, el primer año son ${usdEs('recommended_plan_price_first_year')}.`,
      offer: `Tu oferta fundadora termina el mismo día. Hasta entonces, cualquier plan anual tiene un ${OFF}% de descuento el primer año, aplicado al pagar: ${offerPlans('es')}.`,
    },
  },
  today: {
    en: {
      ...SHARED.en,
      subject: 'Today is your last day of unlimited posts',
      preheader: `From tomorrow, Free is ${F.postsPerMonth} posts a month. Your ${OFF}% off ends today too.`,
      lead: `A quick note from me: today, ${DATE_EN}, is the last day of unlimited posts on your Antwork account. From tomorrow you are on Free: ${F.accounts} accounts and ${F.postsPerMonth} posts a month.`,
      queuedOver: `You have ${plural(QUEUED, '1 post', `{{ ${QUEUED} }} posts`)} scheduled for after ${DATE_EN}. ${plural(HELD, '1 of them goes', `{{ ${HELD} }} of them go`)} past Free's ${F.postsPerMonth} a month, so tonight ${plural(HELD, 'it moves', 'they move')} to your drafts. Nothing is deleted: if you upgrade, the ones still ahead go back on the schedule at their original times.`,
      queuedUnder: `You have ${plural(QUEUED, '1 post', `{{ ${QUEUED} }} posts`)} scheduled for after ${DATE_EN}. They fit within Free's ${F.postsPerMonth} a month, so they go out as planned.`,
      fit: `For how you use it, the plan that fits is ${REC}: ${REC_ACCOUNTS} accounts and unlimited posts. It is normally ${usdEn('recommended_plan_price_yearly')} a year, and with your founding offer, which ends today, the first year is ${usdEn('recommended_plan_price_first_year')}.`,
      offer: `Your founding offer ends today as well: any yearly plan is ${OFF}% off for the first year. ${offerPlans('en')}.`,
    },
    es: {
      ...SHARED.es,
      subject: 'Hoy es tu último día de posts ilimitados',
      preheader: `Desde mañana, el plan Free son ${F.postsPerMonth} posts al mes. Tu ${OFF}% de descuento también termina hoy.`,
      lead: `Una nota rápida: hoy, ${DATE_ES}, es el último día de posts ilimitados en tu cuenta de Antwork. Desde mañana estás en el plan Free: ${F.accounts} cuentas y ${F.postsPerMonth} posts al mes.`,
      queuedOver: `Tienes ${plural(QUEUED, '1 post programado', `{{ ${QUEUED} }} posts programados`)} para después del ${DATE_ES}. ${plural(HELD, '1 de ellos supera', `{{ ${HELD} }} de ellos superan`)} los ${F.postsPerMonth} al mes del plan Free, así que esta noche ${plural(HELD, 'pasa', 'pasan')} a tus borradores. No se borra nada: si mejoras tu plan, los que aún estén por publicarse vuelven a programarse a su hora original.`,
      queuedUnder: `Tienes ${plural(QUEUED, '1 post programado', `{{ ${QUEUED} }} posts programados`)} para después del ${DATE_ES}. Caben en los ${F.postsPerMonth} al mes del plan Free, así que se publican como estaba previsto.`,
      fit: `Para cómo lo usas, el plan que te encaja es ${REC}: ${REC_ACCOUNTS} cuentas y posts ilimitados. Normalmente cuesta ${usdEs('recommended_plan_price_yearly')} al año, y con tu oferta fundadora, que también termina hoy, el primer año son ${usdEs('recommended_plan_price_first_year')}.`,
      offer: `Tu oferta fundadora también termina hoy: cualquier plan anual tiene un ${OFF}% de descuento el primer año. ${offerPlans('es')}.`,
    },
  },
}

/** One of the two notices, in one language. Shared, so both say the same things the same way. */
export function renderGraceEmail(variant: Variant, locale: Locale): LocalizedEmail {
  const c = COPY[variant][locale]
  const campaign = variant === 'today' ? 'free-grace-ending-today' : 'free-grace-ending'
  const url = withUtm(`https://antwork.io${locale === 'es' ? '/es' : ''}/billing`, { campaign, content: 'keep-unlimited' })
  // Each paragraph only for a reader it is true for: no stats for someone who
  // published nothing, no queue line for an empty queue.
  const blocks: Array<[string | null, string]> = [
    [null, c.greeting],
    [null, c.lead],
    // How they have used it: only for someone who published.
    [`${TOTAL} > 0`, c.usage],
    [`${TOTAL} > 0 and ${P}.posts_last_30d_over_free > 0`, c.postedOver],
    [`${TOTAL} > 0 and ${POSTED} > 0 and ${P}.posts_last_30d_over_free == 0`, c.postedUnder],
    // What the end takes from them.
    [`${HELD} > 0`, c.queuedOver],
    [`${QUEUED} > 0 and ${HELD} == 0`, c.queuedUnder],
    [`${P}.accounts_over_free > 0 and ${PAUSED} != blank`, c.paused],
  ]
  // The plan that fits, priced, for someone who used it; the plain offer for everyone else.
  const FIT = `${OFFER} and ${TOTAL} > 0`
  const html = blocks.map(([cond, text]) => (cond ? when(cond, emailText(text)) : emailText(text)))
  const plain = blocks.map(([cond, text]) => (cond ? when(cond, `${text}\n\n`) : `${text}\n\n`))
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      ...html,
      `{% if ${FIT} %}${emailText(c.fit)}{% elsif ${OFFER} %}${emailText(c.offer)}{% else %}${emailText(c.noOffer)}{% endif %}`,
      emailButton(url, c.cta),
      emailText(c.nothing),
      emailText(c.reply, { last: true }),
    ].join('\n'),
    text: [
      plain.join(''),
      `{% if ${FIT} %}${c.fit}{% elsif ${OFFER} %}${c.offer}{% else %}${c.noOffer}{% endif %}\n\n`,
      `${c.cta}: ${url}\n\n`,
      `${c.nothing}\n\n`,
      c.reply,
    ].join(''),
  }
}

/** Sent on `free_grace_ending`, about 3 days before `freeGraceEndsAt`. */
export const freeGraceEnding: LifecycleEmail = {
  key: 'free-grace-ending',
  name: 'Billing — unlimited posts end (3 days before)',
  // A draft workflow in PostHog, created 2026-11-19 (#3078); Iker enables it.
  target: { kind: 'hog_flow_action', id: '01a1f3a9-d391-0000-3754-9b2d11a9098b', actionId: 'email_free_grace_ending' },
  sender: 'iker',
  ...bilingualEmail({ en: renderGraceEmail('ending', 'en'), es: renderGraceEmail('ending', 'es') }, { campaign: 'free-grace-ending', hero: emailHero('grace-ending', 'Three days left of unlimited posts') }),
}
