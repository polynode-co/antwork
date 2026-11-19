import { emailButton, emailHero, emailText } from '../../email-layout'
import { surfaceColors } from '../../colors'
import { PAID_PLANS, PAID_PLAN_NAMES, PLANS, type PaidPlan } from '../../billing/entitlements'
import { plural, type Locale } from './blocks'
import { bilingualEmail, liquidGreeting, withUtm, type LocalizedEmail } from './shell'
import { OFFER_PERCENT, firstYearLine, firstYearUsd, money, plainText, scheduledOnPausedLine } from './trial-copy'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'founding-offer-ending'

/** What the founding-offer sweep measured (`founding_offer_ending`, `billing/pro-trial-sweep.ts`). */
const P = 'event.properties'

const F = PLANS.free
const OFF = OFFER_PERCENT

/** `{% if cond %}html{% endif %}`: a paragraph only some readers get, with no empty one for the rest. */
const when = (cond: string, html: string) => `{% if ${cond} %}${html}{% endif %}`
/** `{% if cond %}a{% else %}b{% endif %}`. */
const either = (cond: string, a: string, b: string) => `{% if ${cond} %}${a}{% else %}${b}{% endif %}`

/**
 * The first year per plan as a table (antwork.pen, "Email v2 · A · Founding
 * offer ending"): name, the monthly price with the year under it, accounts on
 * the right. Hairline rows, like the link lists.
 */
const SANS = "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
const { ink, inkMuted, rule, ruleStrong } = surfaceColors
const PLAN_CELLS: Record<Locale, (plan: PaidPlan) => { price: string; year: string; accounts: string }> = {
  en: (plan) => ({
    price: `${money('en', firstYearUsd(plan) / 12)}/month`,
    year: `${money('en', firstYearUsd(plan))} first year, then ${money('en', PLANS[plan].yearlyUsd)} a year`,
    accounts: `Up to ${PLANS[plan].accounts} accounts`,
  }),
  es: (plan) => ({
    price: `${money('es', firstYearUsd(plan) / 12)}/mes`,
    year: `${money('es', firstYearUsd(plan))} el primer año, después ${money('es', PLANS[plan].yearlyUsd)} al año`,
    accounts: `Hasta ${PLANS[plan].accounts} cuentas`,
  }),
}
function planTable(locale: Locale): string {
  const rows = PAID_PLANS.map((plan, i) => {
    const c = PLAN_CELLS[locale](plan)
    const cell = `padding:12px 0;${i === PAID_PLANS.length - 1 ? '' : `border-bottom:1px solid ${rule};`}font-family:${SANS};`
    return `<tr>
    <td width="96" valign="middle" style="${cell}font-size:14px;font-weight:600;color:${ink};">${PAID_PLAN_NAMES[plan]}</td>
    <td valign="middle" style="${cell}font-size:14px;line-height:1.4;color:${ink};">${c.price}<br /><span style="font-size:12px;color:${inkMuted};">${c.year}</span></td>
    <td align="right" valign="middle" style="${cell}font-size:12.5px;color:${inkMuted};">${c.accounts}</td>
  </tr>`
  })
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 20px;border-top:1px solid ${ruleStrong};border-bottom:1px solid ${ruleStrong};">
  ${rows.join('\n')}
</table>`
}

const PAYING = `${P}.paying`
const ON_TRIAL = `${P}.on_trial`
const ON_GRACE = `${P}.on_grace`

/**
 * `FOUNDING_OFFER_NOTICE_DAYS` (7) before `foundingOfferEndsAt`, to everyone
 * who can still take the offer. The deadline and the halved first year per
 * plan come first, then one button to `/billing`, where the discount is
 * applied by itself. A user on the trial then reads what happens on Free if
 * they do nothing; a monthly payer (`paying`) gets no trial talk at all, only
 * the switch to yearly.
 */
const COPY = {
  en: {
    subject: `Your ${OFF}% off ends on {{ ${P}.offer_ends_on_en }}`,
    preheader: `${plural(`${P}.days_left`, '1 day', `{{ ${P}.days_left }} days`)} left to take a yearly plan at half price for the first year.`,
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    lead: either(
      PAYING,
      `A quick reminder from me: your founding offer ends on {{ ${P}.offer_ends_on_en }}, in ${plural(`${P}.days_left`, '1 day', `{{ ${P}.days_left }} days`)}. You are on {{ ${P}.paid_plan_name }} monthly, and if you switch to yearly before then, your first year is ${OFF}% off. It is applied when you switch, no code needed.`,
      `A quick reminder from me: your founding offer ends on {{ ${P}.offer_ends_on_en }}, in ${plural(`${P}.days_left`, '1 day', `{{ ${P}.days_left }} days`)}. Until then, any yearly plan is ${OFF}% off for the first year. It is applied at checkout, no code needed.`
    ),
    intro: 'Here is your first year at half price:',
    cta: `Claim ${OFF}% off`,
    free: `If you do nothing, that is fine too. On {{ ${P}.trial_ends_on_en }} your account moves to Free: ${F.accounts} accounts and ${F.postsPerMonth} posts a month, at no cost.`,
    grace: `If you do nothing, that is fine too. After {{ ${P}.offer_ends_on_en }} you stay on Free with your ${F.accounts} accounts, and posts go from unlimited to ${F.postsPerMonth} a month.`,
    paused: `${plural(`${P}.accounts_over_free`, 'Your least-used account would pause then. It stays connected, but it stops publishing', `Your {{ ${P}.accounts_over_free }} least-used accounts would pause then. They stay connected, but they stop publishing`)} until you upgrade or choose which ${F.accounts} stay active.`,
    reply: 'Questions, or not sure which plan fits? Reply, I read every one.',
    reason: 'You get this because your Antwork account has the founding offer, and it ends soon.',
  },
  es: {
    subject: `Tu ${OFF}% de descuento termina el {{ ${P}.offer_ends_on_es }}`,
    preheader: `${plural(`${P}.days_left`, 'Queda 1 día', `Quedan {{ ${P}.days_left }} días`)} para elegir un plan anual con el primer año a mitad de precio.`,
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    lead: either(
      PAYING,
      `Un recordatorio rápido: tu oferta fundadora termina el {{ ${P}.offer_ends_on_es }}, dentro de ${plural(`${P}.days_left`, '1 día', `{{ ${P}.days_left }} días`)}. Tienes {{ ${P}.paid_plan_name }} mensual, y si pasas a anual antes, tu primer año tiene un ${OFF}% de descuento. Se aplica al cambiar, sin código.`,
      `Un recordatorio rápido: tu oferta fundadora termina el {{ ${P}.offer_ends_on_es }}, dentro de ${plural(`${P}.days_left`, '1 día', `{{ ${P}.days_left }} días`)}. Hasta entonces, cualquier plan anual tiene un ${OFF}% de descuento el primer año. Se aplica al pagar, sin código.`
    ),
    intro: 'Así queda tu primer año a mitad de precio:',
    cta: `Conseguir el ${OFF}% de descuento`,
    free: `Si no haces nada, también está bien. El {{ ${P}.trial_ends_on_es }} tu cuenta pasa al plan Free: ${F.accounts} cuentas y ${F.postsPerMonth} posts al mes, sin coste.`,
    grace: `Si no haces nada, también está bien. Después del {{ ${P}.offer_ends_on_es }} sigues en el plan Free con tus ${F.accounts} cuentas, y las publicaciones pasan de ilimitadas a ${F.postsPerMonth} al mes.`,
    paused: `${plural(`${P}.accounts_over_free`, 'Tu cuenta menos usada se pausaría entonces. Sigue conectada, pero deja de publicar', `Tus {{ ${P}.accounts_over_free }} cuentas menos usadas se pausarían entonces. Siguen conectadas, pero dejan de publicar`)} hasta que mejores el plan o elijas qué ${F.accounts} siguen activas.`,
    reply: '¿Dudas, o no sabes qué plan te encaja? Responde, leo todos.',
    reason: 'Recibes esto porque tu cuenta de Antwork tiene la oferta fundadora y termina pronto.',
  },
}

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  // The plan page: it shows the discounted prices and starts the checkout (or
  // the switch to yearly) that carries the coupon.
  const url = withUtm(`https://antwork.io${locale === 'es' ? '/es' : ''}/billing`, { campaign: CAMPAIGN, content: 'claim-offer' })
  const plans = PAID_PLANS.map((plan) => firstYearLine(locale, plan))
  const overFree = `${ON_TRIAL} and ${P}.accounts_over_free > 0`
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailText(c.greeting),
      emailText(c.lead),
      emailText(c.intro),
      planTable(locale),
      emailButton(url, c.cta),
      when(ON_TRIAL, emailText(c.free)),
      when(ON_GRACE, emailText(c.grace)),
      when(overFree, emailText(c.paused)),
      `{% if ${ON_TRIAL} %}${scheduledOnPausedLine(locale, P, (s) => emailText(s))}{% endif %}`,
      emailText(c.reply, { last: true }),
    ].join('\n'),
    text: [
      c.greeting, '', c.lead, '', c.intro, '',
      ...plans.flatMap((line) => [plainText(line), '']),
      `${c.cta}: ${url}`, '',
      when(ON_TRIAL, `${c.free}\n\n`) + when(ON_GRACE, `${c.grace}\n\n`) + when(overFree, `${c.paused}\n\n`) +
        `{% if ${ON_TRIAL} %}${scheduledOnPausedLine(locale, P, (s) => `${s}\n\n`)}{% endif %}` + c.reply,
    ].join('\n'),
  }
}

/** Sent on `founding_offer_ending`, which the daily sweep fires `FOUNDING_OFFER_NOTICE_DAYS` before the offer ends. */
export const foundingOfferEnding: LifecycleEmail = {
  key: 'founding-offer-ending',
  name: 'Billing — founding offer ending',
  // A draft workflow in PostHog (pricing-v2), created 2026-10-29; enabled on launch day.
  target: { kind: 'hog_flow_action', id: '01a188ae-44f0-0000-3ad1-1410b8bf7ba5', actionId: 'email_founding_offer_ending' },
  sender: 'iker',
  ...bilingualEmail({ en: render('en'), es: render('es') }, { campaign: CAMPAIGN, hero: emailHero('founding-offer-ending', 'Your founding offer: 50% off your first year, ending November 30') }),
}
