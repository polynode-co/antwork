import { emailButton, emailImage, emailText } from '../../email-layout'
import { PLANS } from '../../billing/entitlements'
import { usd } from '../../billing/plan-copy-vars'
import type { Locale } from './blocks'
import { bilingualEmail, liquidGreeting, withUtm, type LocalizedEmail } from './shell'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'pricing-change-notice'

/**
 * The last day of the Pro trial and the founding offer: the migration ran with
 * `--trial-ends=2026-11-30T23:59:59Z --founding-offer --apply`.
 * CONFIRM BEFORE SENDING: it must match the `foundingOfferEndsAt` the run wrote.
 */
const OFFER_ENDS = { en: 'November 30', es: '30 de noviembre' } as const
const NOTICE_DAYS = 30

const F = PLANS.free
const B = PLANS.builder
const Z = PLANS.business
const S = PLANS.scale
const A = PLANS.agency
const OFF = PLANS.foundingOffer.percentOff
const firstYear = (yearlyUsd: number) => (yearlyUsd * (100 - OFF)) / 100
/** Spanish writes the decimal with a comma: 7,50 $. */
const usdEs = (amount: number) => usd(amount).replace('.', ',')

/**
 * What existing users built with Antwork before the plans: published posts and
 * external users, read 2026-10-26 (posts across all networks).
 */
const NETWORKS_SO_FAR = 8

/**
 * The notice to existing users (pricing v2, step 8), sent once as a PostHog
 * broadcast on the day `migrate-to-plans.js` runs (launched 2026-10-30).
 * Not to accounts kept on an older price nor to comps.
 *
 * Laid out like pen.dev's: the offer and its button first, then a thank-you,
 * then what each plan costs in the first year, then Free, then the button
 * again. Nothing changes for them today (they are on Pro for 30 days); the
 * discount is applied by itself at checkout on the plan page.
 */
const COPY = {
  en: {
    subject: `${OFF}% off your first year of Antwork Pro`,
    preheader: `Paid plans are here. Your first year is half off until ${OFFER_ENDS.en}.`,
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    lead: `Paid plans are live in Antwork from today, and I want to mark the moment with the people who got it here. If you pick a yearly Pro, Business, Scale or Agency plan by ${OFFER_ENDS.en}, your first year is half off. For Pro, that comes to $${usd(firstYear(B.yearlyUsd) / 12)} a month.`,
    thanks: `So much of Antwork today started with you. You connected your accounts while it was still rough, and published ${POSTS_SO_FAR.en} posts on ${NETWORKS_SO_FAR} networks through it. Every time something broke or was missing for you, it got fixed for everyone after you. I am really grateful for that.`,
    firstYear: `Here is what your first year looks like:`,
    pro: `<strong>Pro: $${usd(firstYear(B.yearlyUsd) / 12)}/month</strong><br />Up to ${B.accounts} social accounts, unlimited posts, analytics on what works, and higher daily posting limits.`,
    business: `<strong>Business: $${usd(firstYear(Z.yearlyUsd) / 12)}/month</strong><br />Up to ${Z.accounts} accounts for several brands or pages.`,
    scale: `<strong>Scale: $${usd(firstYear(S.yearlyUsd) / 12)}/month</strong><br />Up to ${S.accounts} accounts for many brands at once.`,
    agency: `<strong>Agency: $${usd(firstYear(A.yearlyUsd) / 12)}/month</strong><br />Up to ${A.accounts} accounts for the brands you run for clients, with client approvals, a private link per client to review posts and connect their accounts, a monthly report per client, and all your clients in one view.`,
    today: `Nothing changes for you today: your account is on Pro for the next ${NOTICE_DAYS} days. The discount is applied at checkout, no code needed. After ${OFFER_ENDS.en}, Pro is $${usd(B.monthlyUsd)} a month or $${usd(B.yearlyUsd)} a year, Business $${usd(Z.monthlyUsd)} a month or $${usd(Z.yearlyUsd)} a year, Scale $${usd(S.monthlyUsd)} a month or $${usd(S.yearlyUsd)} a year, and Agency $${usd(A.monthlyUsd)} a month or $${usd(A.yearlyUsd)} a year.`,
    free: `And if Free is all you need, that is totally fine. You keep ${F.accounts} social accounts and ${F.postsPerMonth} posts a month, drafted by your own AI, with no card. If you have more than ${F.accounts} accounts then, the newest ones are paused, not deleted.`,
    banner: `Founding offer: ${OFF}% off your first year of Pro, $${usd(firstYear(B.yearlyUsd) / 12)} a month billed yearly`,
    cta: `Claim ${OFF}% off`,
    reply: 'Questions, or a case this does not fit? Reply, I read every one.',
    reason: 'You get this because you have an Antwork account and its pricing is changing.',
  },
  es: {
    subject: `${OFF}% de descuento en tu primer año de Antwork Pro`,
    preheader: `Llegan los planes de pago. Tu primer año a mitad de precio hasta el ${OFFER_ENDS.es}.`,
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    lead: `Desde hoy Antwork tiene planes de pago, y quiero celebrarlo con quienes lo habéis traído hasta aquí. Si eliges un plan anual Pro, Business, Scale o Agency hasta el ${OFFER_ENDS.es}, tu primer año sale a mitad de precio. En Pro, son ${usdEs(firstYear(B.yearlyUsd) / 12)} $ al mes.`,
    thanks: `Gran parte de lo que es Antwork hoy empezó contigo. Conectaste tus cuentas cuando todavía estaba verde, y entre todos habéis publicado ${POSTS_SO_FAR.es} posts en ${NETWORKS_SO_FAR} redes con él. Cada vez que algo fallaba o faltaba, se arregló para todos los que vinieron después. Te lo agradezco de verdad.`,
    firstYear: `Así queda tu primer año:`,
    pro: `<strong>Pro: ${usdEs(firstYear(B.yearlyUsd) / 12)} $/mes</strong><br />Hasta ${B.accounts} cuentas sociales, posts ilimitados, analíticas de lo que funciona y límites diarios más altos.`,
    business: `<strong>Business: ${usdEs(firstYear(Z.yearlyUsd) / 12)} $/mes</strong><br />Hasta ${Z.accounts} cuentas para varias marcas o páginas.`,
    scale: `<strong>Scale: ${usdEs(firstYear(S.yearlyUsd) / 12)} $/mes</strong><br />Hasta ${S.accounts} cuentas para muchas marcas a la vez.`,
    agency: `<strong>Agency: ${usdEs(firstYear(A.yearlyUsd) / 12)} $/mes</strong><br />Hasta ${A.accounts} cuentas para las marcas que llevas para clientes, con aprobaciones del cliente, un enlace privado por cliente para revisar posts y conectar sus cuentas, un informe mensual por cliente y todos tus clientes en una sola vista.`,
    today: `Hoy no cambia nada para ti: tu cuenta tiene Pro durante los próximos ${NOTICE_DAYS} días. El descuento se aplica al pagar, sin código. Después del ${OFFER_ENDS.es}, Pro cuesta ${usdEs(B.monthlyUsd)} $ al mes o ${usdEs(B.yearlyUsd)} $ al año, Business ${usdEs(Z.monthlyUsd)} $ al mes o ${usdEs(Z.yearlyUsd)} $ al año, Scale ${usdEs(S.monthlyUsd)} $ al mes o ${usdEs(S.yearlyUsd)} $ al año y Agency ${usdEs(A.monthlyUsd)} $ al mes o ${usdEs(A.yearlyUsd)} $ al año.`,
    free: `Y si te basta con el plan gratuito, perfecto. Mantienes ${F.accounts} cuentas sociales y ${F.postsPerMonth} posts al mes, redactados por tu propia IA, sin tarjeta. Si entonces tienes más de ${F.accounts} cuentas, las más recientes se pausan, no se borran.`,
    banner: `Oferta fundadora: ${OFF}% de descuento en tu primer año de Pro, ${usdEs(firstYear(B.yearlyUsd) / 12)} $ al mes con facturación anual`,
    cta: `Conseguir el ${OFF}% de descuento`,
    reply: '¿Dudas o un caso que no encaja? Responde, leo todos.',
    reason: 'Recibes esto porque tienes una cuenta de Antwork y sus precios cambian.',
  },
}

/** A plan line's plain-text twin: the `<strong>` and `<br />` go. */
const plain = (html: string) => html.replace(/<br \/>/g, '\n').replace(/<[^>]+>/g, '')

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
      emailButton(url, c.cta),
      emailText(c.thanks),
      emailText(c.firstYear),
      emailText(c.pro),
      emailText(c.business),
      emailText(c.scale),
      emailText(c.agency),
      emailText(c.today),
      emailText(c.free),
      emailButton(url, c.cta),
      emailText(c.reply, { last: true }),
    ].join('\n'),
    text: [
      c.greeting, '', c.lead, '', `${c.cta}: ${url}`, '', c.thanks, '', c.firstYear, '',
      plain(c.pro), '', plain(c.business), '', plain(c.scale), '', plain(c.agency), '', c.today, '', c.free, '',
      `${c.cta}: ${url}`, '', c.reply,
    ].join('\n'),
  }
}

export const pricingChangeNotice: LifecycleEmail = {
  key: 'pricing-change-notice',
  name: 'Billing — pricing change notice (existing users)',
  // The broadcast "Pricing v2 · founding offer notice (existing users)".
  target: { kind: 'hog_flow_action', id: '01a17856-dc8a-0000-d461-2a8e935d3f0f', actionId: 'email_1' },
  ...bilingualEmail({ en: render('en'), es: render('es') }, { campaign: CAMPAIGN }),
}
