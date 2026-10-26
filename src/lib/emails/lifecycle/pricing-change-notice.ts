import { emailButton, emailImage, emailText } from '../../email-layout'
import { PLANS } from '../../billing/entitlements'
import { usd } from '../../billing/plan-copy-vars'
import type { Locale } from './blocks'
import { bilingualEmail, liquidGreeting, withUtm, type LocalizedEmail } from './shell'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'pricing-change-notice'

/**
 * The day the 30-day Pro trial and the founding offer end: 30 days after
 * `scripts/migrate-to-plans.js --trial-days=30 --founding-offer --apply` runs.
 * CONFIRM BEFORE SENDING: it must match the `foundingOfferEndsAt` the run wrote.
 */
const OFFER_ENDS = { en: 'November 25', es: '25 de noviembre' } as const
const NOTICE_DAYS = 30

const F = PLANS.free
const B = PLANS.builder
const Z = PLANS.business
const OFF = PLANS.foundingOffer.percentOff
const firstYear = (yearlyUsd: number) => (yearlyUsd * (100 - OFF)) / 100
/** Spanish writes the decimal with a comma: 7,50 $. */
const usdEs = (amount: number) => usd(amount).replace('.', ',')

/**
 * The notice to existing users (pricing v2, step 8), sent once as a PostHog
 * broadcast on the day `migrate-to-plans.js` runs. Not to anyone kept on
 * an older price, nor to comps: neither gets the founding offer.
 *
 * Says what changes for them and when, that nothing changes today (they are
 * on Pro for 30 days), and the founding offer: half off the first year of a
 * yearly plan until the trial ends, applied by itself at checkout. The button
 * opens the plan page, which shows the discounted prices.
 */
const COPY = {
  en: {
    subject: `${OFF}% off your first year of Antwork Pro`,
    preheader: `Paid plans are here. You are on Pro for ${NOTICE_DAYS} days, and your first year is half off until ${OFFER_ENDS.en}.`,
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    lead: `Antwork has paid plans from today, and I wanted you to hear it from me first. You were here before them, so you get a better deal than anyone who comes later.`,
    today: `Nothing changes for you today. Your account is on Pro for the next ${NOTICE_DAYS} days: up to ${B.accounts} social accounts, unlimited posts and analytics.`,
    offer: `If you pick a yearly plan before ${OFFER_ENDS.en}, your first year is ${OFF}% off. Pro comes to $${usd(firstYear(B.yearlyUsd))} for the year ($${usd(firstYear(B.yearlyUsd) / 12)} a month), Business to $${usd(firstYear(Z.yearlyUsd))} for ${Z.accounts} accounts. The discount is applied at checkout, no code needed.`,
    after: `After ${OFFER_ENDS.en}, Pro is $${usd(B.monthlyUsd)} a month or $${usd(B.yearlyUsd)} a year and Business $${usd(Z.monthlyUsd)} a month or $${usd(Z.yearlyUsd)} a year.`,
    free: `And if Free is all you need, that is fine: it keeps ${F.accounts} social accounts and ${F.postsPerMonth} posts a month, with no card. If you have more than ${F.accounts} accounts then, the newest ones are paused, not deleted.`,
    banner: `Founding offer: ${OFF}% off your first year of Pro, $${usd(firstYear(B.yearlyUsd) / 12)} a month billed yearly`,
    cta: `Claim ${OFF}% off`,
    reply: 'Questions, or a case this does not fit? Reply, I read every one.',
    reason: 'You get this because you have an Antwork account and its pricing is changing.',
  },
  es: {
    subject: `${OFF}% de descuento en tu primer año de Antwork Pro`,
    preheader: `Llegan los planes de pago. Tienes Pro ${NOTICE_DAYS} días, y tu primer año a mitad de precio hasta el ${OFFER_ENDS.es}.`,
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    lead: `Desde hoy Antwork tiene planes de pago, y quería que lo supieras por mí primero. Estabas aquí antes, así que tienes un precio mejor que quien llegue después.`,
    today: `Hoy no cambia nada para ti. Tu cuenta tiene Pro durante los próximos ${NOTICE_DAYS} días: hasta ${B.accounts} cuentas sociales, posts ilimitados y analíticas.`,
    offer: `Si eliges un plan anual antes del ${OFFER_ENDS.es}, tu primer año tiene un ${OFF}% de descuento. Pro se queda en ${usdEs(firstYear(B.yearlyUsd))} $ el año (${usdEs(firstYear(B.yearlyUsd) / 12)} $ al mes), y Business en ${usdEs(firstYear(Z.yearlyUsd))} $ por ${Z.accounts} cuentas. El descuento se aplica al pagar, sin código.`,
    after: `Después del ${OFFER_ENDS.es}, Pro cuesta ${usdEs(B.monthlyUsd)} $ al mes o ${usdEs(B.yearlyUsd)} $ al año, y Business ${usdEs(Z.monthlyUsd)} $ al mes o ${usdEs(Z.yearlyUsd)} $ al año.`,
    free: `Y si te basta con el plan gratuito, perfecto: mantiene ${F.accounts} cuentas sociales y ${F.postsPerMonth} posts al mes, sin tarjeta. Si entonces tienes más de ${F.accounts} cuentas, las más recientes se pausan, no se borran.`,
    banner: `Oferta fundadora: ${OFF}% de descuento en tu primer año de Pro, ${usdEs(firstYear(B.yearlyUsd) / 12)} $ al mes con facturación anual`,
    cta: `Conseguir el ${OFF}% de descuento`,
    reply: '¿Dudas o un caso que no encaja? Responde, leo todos.',
    reason: 'Recibes esto porque tienes una cuenta de Antwork y sus precios cambian.',
  },
}

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  // The plan page, not /pricing: it shows the discounted prices and starts
  // the checkout that carries the coupon. Logged out, it signs them in and
  // comes back here.
  const url = withUtm(`https://antwork.io${locale === 'es' ? '/es' : ''}/billing`, { campaign: CAMPAIGN, content: 'claim-offer' })
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      // The banner bakes in Pro's first-year price: re-render
      // public/email/founding-offer-{en,es}.png if the plans or the offer change.
      emailImage(`https://antwork.io/email/founding-offer-${locale}.png`, c.banner, { href: url }),
      emailText(c.greeting),
      emailText(c.lead),
      emailText(c.today),
      emailText(c.offer),
      emailButton(url, c.cta),
      emailText(c.after),
      emailText(c.free),
      emailText(c.reply, { last: true }),
    ].join('\n'),
    text: [c.greeting, '', c.lead, '', c.today, '', c.offer, '', `${c.cta}: ${url}`, '', c.after, '', c.free, '', c.reply].join('\n'),
  }
}

export const pricingChangeNotice: LifecycleEmail = {
  key: 'pricing-change-notice',
  name: 'Billing — pricing change notice (existing users)',
  target: { kind: 'unpublished' },
  ...bilingualEmail({ en: render('en'), es: render('es') }, { campaign: CAMPAIGN }),
}
