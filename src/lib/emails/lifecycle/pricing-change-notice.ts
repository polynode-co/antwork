import { emailButton, emailText } from '../../email-layout'
import { surfaceColors } from '../../colors'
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
 */
const NETWORKS_SO_FAR = 8

/**
 * The notice to existing users (pricing v2, step 8), sent once as a PostHog
 * broadcast on the day the plans migration runs (launched 2026-10-30).
 * Not to accounts kept on an older price nor to comps.
 *
 * Laid out as a note from Iker (antwork.pen, "Email v2 · A · Pricing change
 * notice"): the offer, a thank-you, what each plan costs in the first year,
 * then Free, then one button after the numbers. No banner and no button up
 * top: those made it read as a promotion. Nothing changes for them today
 * (Free's accounts, unlimited posts until the offer ends); the discount is
 * applied by itself at checkout on the plan page.
 */
const COPY = {
  en: {
    subject: `${OFF}% off your first year of Antwork Pro`,
    preheader: `Paid plans are here. Your first year is half off until ${OFFER_ENDS.en}.`,
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    lead: `Paid plans are live in Antwork from today, and I want to mark the moment with the people who got it here. If you pick a yearly Pro, Business, Scale or Agency plan by ${OFFER_ENDS.en}, your first year is half off. For Pro, that comes to $${usd(firstYear(B.yearlyUsd) / 12)} a month.`,
    thanks: `So much of Antwork today started with you. You connected your accounts while it was still rough, and every time something broke or was missing for you, it got fixed for everyone after you. I am really grateful for that.`,
    firstYear: `Here is what your first year looks like:`,
    plans: [
      ['Pro', `$${usd(firstYear(B.yearlyUsd) / 12)}/month`, `Up to ${B.accounts} social accounts, unlimited posts, analytics on what works, and higher daily posting limits.`],
      ['Business', `$${usd(firstYear(Z.yearlyUsd) / 12)}/month`, `Up to ${Z.accounts} accounts for several brands or pages.`],
      ['Scale', `$${usd(firstYear(S.yearlyUsd) / 12)}/month`, `Up to ${S.accounts} accounts for many brands at once.`],
      ['Agency', `$${usd(firstYear(A.yearlyUsd) / 12)}/month`, `Up to ${A.accounts} accounts for the brands you run for clients, with client approvals, a private link per client to review posts and connect their accounts, a monthly report per client, and all your clients in one view.`],
    ] as PlanRow[],
    today: `Nothing changes for you today: until ${OFFER_ENDS.en} you keep your ${F.accounts} social accounts and unlimited posts, as now. The discount is applied at checkout, no code needed. After ${OFFER_ENDS.en}, Pro is $${usd(B.monthlyUsd)} a month or $${usd(B.yearlyUsd)} a year, Business $${usd(Z.monthlyUsd)} or $${usd(Z.yearlyUsd)}, Scale $${usd(S.monthlyUsd)} or $${usd(S.yearlyUsd)}, and Agency $${usd(A.monthlyUsd)} or $${usd(A.yearlyUsd)}.`,
    free: `And if Free is all you need, that is totally fine. After ${OFFER_ENDS.en} you keep your ${F.accounts} social accounts with ${F.postsPerMonth} posts a month, drafted by your own AI, with no card.`,
    cta: `Claim ${OFF}% off`,
    reply: 'Questions, or a case this does not fit? Reply, I read every one.',
    reason: 'You get this because you have an Antwork account and its pricing is changing.',
  },
  es: {
    subject: `${OFF}% de descuento en tu primer año de Antwork Pro`,
    preheader: `Llegan los planes de pago. Tu primer año a mitad de precio hasta el ${OFFER_ENDS.es}.`,
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    lead: `Desde hoy Antwork tiene planes de pago, y quiero celebrarlo con quienes lo habéis traído hasta aquí. Si eliges un plan anual Pro, Business, Scale o Agency hasta el ${OFFER_ENDS.es}, tu primer año sale a mitad de precio. En Pro, son ${usdEs(firstYear(B.yearlyUsd) / 12)} $ al mes.`,
    thanks: `Gran parte de lo que es Antwork hoy empezó contigo. Conectaste tus cuentas cuando todavía estaba verde, y cada vez que algo fallaba o faltaba, se arregló para todos los que vinieron después. Te lo agradezco de verdad.`,
    firstYear: `Así queda tu primer año:`,
    plans: [
      ['Pro', `${usdEs(firstYear(B.yearlyUsd) / 12)} $/mes`, `Hasta ${B.accounts} cuentas sociales, posts ilimitados, analíticas de lo que funciona y límites diarios más altos.`],
      ['Business', `${usdEs(firstYear(Z.yearlyUsd) / 12)} $/mes`, `Hasta ${Z.accounts} cuentas para varias marcas o páginas.`],
      ['Scale', `${usdEs(firstYear(S.yearlyUsd) / 12)} $/mes`, `Hasta ${S.accounts} cuentas para muchas marcas a la vez.`],
      ['Agency', `${usdEs(firstYear(A.yearlyUsd) / 12)} $/mes`, `Hasta ${A.accounts} cuentas para las marcas que llevas para clientes, con aprobaciones del cliente, un enlace privado por cliente para revisar posts y conectar sus cuentas, un informe mensual por cliente y todos tus clientes en una sola vista.`],
    ] as PlanRow[],
    today: `Hoy no cambia nada para ti: hasta el ${OFFER_ENDS.es} mantienes tus ${F.accounts} cuentas sociales y publicaciones ilimitadas, como ahora. El descuento se aplica al pagar, sin código. Después del ${OFFER_ENDS.es}, Pro cuesta ${usdEs(B.monthlyUsd)} $ al mes o ${usdEs(B.yearlyUsd)} $ al año, Business ${usdEs(Z.monthlyUsd)} $ o ${usdEs(Z.yearlyUsd)} $, Scale ${usdEs(S.monthlyUsd)} $ o ${usdEs(S.yearlyUsd)} $ y Agency ${usdEs(A.monthlyUsd)} $ o ${usdEs(A.yearlyUsd)} $.`,
    free: `Y si te basta con el plan Free, perfecto. Después del ${OFFER_ENDS.es} mantienes tus ${F.accounts} cuentas sociales con ${F.postsPerMonth} posts al mes, redactados por tu propia IA, sin tarjeta.`,
    cta: `Conseguir el ${OFF}% de descuento`,
    reply: '¿Dudas o un caso que no encaja? Responde, leo todos.',
    reason: 'Recibes esto porque tienes una cuenta de Antwork y sus precios cambian.',
  },
}

/** A plan's name, first-year monthly price and what it includes. */
type PlanRow = [name: string, price: string, detail: string]

const SANS = "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
const { ink, inkSoft, flame, rule, ruleStrong } = surfaceColors

/** The plans as a table: name with its price in flame on the left, what it includes on the right. */
function planTable(plans: PlanRow[]): string {
  const rows = plans.map(([name, price, detail], i) => {
    const cell = `padding:12px 0;${i === plans.length - 1 ? '' : `border-bottom:1px solid ${rule};`}font-family:${SANS};`
    return `<tr>
    <td width="120" valign="top" style="${cell}font-size:14px;line-height:1.4;"><strong style="color:${ink};">${name}</strong><br /><span style="font-size:13px;color:${flame};">${price}</span></td>
    <td valign="top" style="${cell}padding-left:16px;font-size:13px;line-height:1.55;color:${inkSoft};">${detail}</td>
  </tr>`
  })
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 20px;border-top:1px solid ${ruleStrong};border-bottom:1px solid ${ruleStrong};">
  ${rows.join('\n')}
</table>`
}

/** A plan row's plain-text twin. */
const plain = ([name, price, detail]: PlanRow) => `${name}: ${price}\n${detail}`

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
      emailText(c.greeting),
      emailText(c.lead),
      emailText(c.thanks),
      emailText(c.firstYear),
      planTable(c.plans),
      emailText(c.today),
      emailText(c.free),
      emailButton(url, c.cta),
      emailText(c.reply, { last: true }),
    ].join('\n'),
    text: [
      c.greeting, '', c.lead, '', c.thanks, '', c.firstYear, '',
      ...c.plans.flatMap((row) => [plain(row), '']), c.today, '', c.free, '',
      `${c.cta}: ${url}`, '', c.reply,
    ].join('\n'),
  }
}

export const pricingChangeNotice: LifecycleEmail = {
  key: 'pricing-change-notice',
  name: 'Billing — pricing change notice (existing users)',
  // The broadcast "Pricing v2 · founding offer notice (existing users)".
  target: { kind: 'hog_flow_action', id: '01a17856-dc8a-0000-d461-2a8e935d3f0f', actionId: 'email_1' },
  sender: 'iker',
  ...bilingualEmail({ en: render('en'), es: render('es') }, { campaign: CAMPAIGN }),
}
