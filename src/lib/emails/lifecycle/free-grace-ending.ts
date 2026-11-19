import { emailButton, emailText } from '../../email-layout'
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
 * What the copy promises is what the code does at the end: nothing is moved.
 * Posts already scheduled for after it still publish, and they count toward
 * Free's posts in their month.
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
const OVER = `${P}.scheduled_over_free`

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
    postedOver: `In the last 30 days you published {{ ${POSTED} }} posts through Antwork, {{ ${P}.posts_last_30d_over_free }} more than Free allows in a month.`,
    postedUnder: `In the last 30 days you published ${plural(POSTED, '1 post', `{{ ${POSTED} }} posts`)} through Antwork, which fits within Free's ${F.postsPerMonth}.`,
    queuedOver: `You have ${plural(QUEUED, '1 post', `{{ ${QUEUED} }} posts`)} scheduled for after ${DATE_EN}. They still go out as planned, but they count toward Free's ${F.postsPerMonth} a month, so you will not be able to schedule anything new in those months.`,
    queuedUnder: `You have ${plural(QUEUED, '1 post', `{{ ${QUEUED} }} posts`)} scheduled for after ${DATE_EN}. They still go out as planned, and they count toward Free's ${F.postsPerMonth} a month.`,
    noOffer: `If you want to keep posting without a monthly limit, Pro is ${money('en', PLANS.builder.monthlyUsd)} a month.`,
    cta: 'Keep unlimited posts',
    nothing: `If ${F.postsPerMonth} posts a month is enough for you, there is nothing to do. Your account and your ${F.accounts} accounts stay as they are.`,
    reply: 'Questions, or not sure what fits? Reply, I read every one.',
    reason: `You get this because your account kept unlimited posts after our pricing change, and that ends on ${DATE_EN}.`,
  },
  es: {
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    postedOver: `En los últimos 30 días publicaste {{ ${POSTED} }} posts con Antwork, {{ ${P}.posts_last_30d_over_free }} más de los que el plan Free permite en un mes.`,
    postedUnder: `En los últimos 30 días publicaste ${plural(POSTED, '1 post', `{{ ${POSTED} }} posts`)} con Antwork, dentro de los ${F.postsPerMonth} del plan Free.`,
    queuedOver: `Tienes ${plural(QUEUED, '1 post programado', `{{ ${QUEUED} }} posts programados`)} para después del ${DATE_ES}. Se publican igual, pero cuentan para los ${F.postsPerMonth} al mes del plan Free, así que no podrás programar nada nuevo esos meses.`,
    queuedUnder: `Tienes ${plural(QUEUED, '1 post programado', `{{ ${QUEUED} }} posts programados`)} para después del ${DATE_ES}. Se publican igual, y cuentan para los ${F.postsPerMonth} al mes del plan Free.`,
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
      offer: `Your founding offer ends the same day. Until then, any yearly plan is ${OFF}% off for the first year, applied at checkout: ${offerPlans('en')}.`,
    },
    es: {
      ...SHARED.es,
      subject: `Tus posts ilimitados terminan el ${DATE_ES}`,
      preheader: `Después, el plan Free son ${F.postsPerMonth} posts al mes. Tu ${OFF}% de descuento termina el mismo día.`,
      lead: `Un aviso rápido: el ${DATE_ES} tu cuenta de Antwork pasa del todo al plan Free. Mantienes tus ${F.accounts} cuentas, y las publicaciones pasan de ilimitadas a ${F.postsPerMonth} al mes.`,
      offer: `Tu oferta fundadora termina el mismo día. Hasta entonces, cualquier plan anual tiene un ${OFF}% de descuento el primer año, aplicado al pagar: ${offerPlans('es')}.`,
    },
  },
  today: {
    en: {
      ...SHARED.en,
      subject: 'Today is your last day of unlimited posts',
      preheader: `From tomorrow, Free is ${F.postsPerMonth} posts a month. Your ${OFF}% off ends today too.`,
      lead: `A quick note from me: today, ${DATE_EN}, is the last day of unlimited posts on your Antwork account. From tomorrow you are on Free: ${F.accounts} accounts and ${F.postsPerMonth} posts a month.`,
      offer: `Your founding offer ends today as well: any yearly plan is ${OFF}% off for the first year. ${offerPlans('en')}.`,
    },
    es: {
      ...SHARED.es,
      subject: 'Hoy es tu último día de posts ilimitados',
      preheader: `Desde mañana, el plan Free son ${F.postsPerMonth} posts al mes. Tu ${OFF}% de descuento también termina hoy.`,
      lead: `Una nota rápida: hoy, ${DATE_ES}, es el último día de posts ilimitados en tu cuenta de Antwork. Desde mañana estás en el plan Free: ${F.accounts} cuentas y ${F.postsPerMonth} posts al mes.`,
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
    [`${P}.posts_last_30d_over_free > 0`, c.postedOver],
    [`${POSTED} > 0 and ${P}.posts_last_30d_over_free == 0`, c.postedUnder],
    [`${OVER} > 0`, c.queuedOver],
    [`${QUEUED} > 0 and ${OVER} == 0`, c.queuedUnder],
  ]
  const html = blocks.map(([cond, text]) => (cond ? when(cond, emailText(text)) : emailText(text)))
  const plain = blocks.map(([cond, text]) => (cond ? when(cond, `${text}\n\n`) : `${text}\n\n`))
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      ...html,
      `{% if ${OFFER} %}${emailText(c.offer)}{% else %}${emailText(c.noOffer)}{% endif %}`,
      emailButton(url, c.cta),
      emailText(c.nothing),
      emailText(c.reply, { last: true }),
    ].join('\n'),
    text: [
      plain.join(''),
      `{% if ${OFFER} %}${c.offer}{% else %}${c.noOffer}{% endif %}\n\n`,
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
  ...bilingualEmail({ en: renderGraceEmail('ending', 'en'), es: renderGraceEmail('ending', 'es') }, { campaign: 'free-grace-ending' }),
}
