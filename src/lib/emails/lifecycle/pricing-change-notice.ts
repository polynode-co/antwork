import { emailButton, emailText } from '../../email-layout'
import { PLANS } from '../../billing/entitlements'
import { usd } from '../../billing/plan-copy-vars'
import type { Locale } from './blocks'
import { bilingualEmail, liquidGreeting, withUtm, type LocalizedEmail } from './shell'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'pricing-change-notice'

/**
 * The day existing users move to the plans (`scripts/migrate-to-plans.js`).
 * CONFIRM BEFORE SENDING: it must be at least 30 days after this email goes out.
 */
const EFFECTIVE = { en: 'November 25', es: '25 de noviembre' } as const

const F = PLANS.free
const B = PLANS.builder
const Z = PLANS.business

/**
 * The 30-day notice to existing users (pricing v2, step 8). Sent once, as a
 * PostHog broadcast to people with no live subscription; the $5-per-account
 * payer, comps and legacy paid plans are not moved and do not get it.
 *
 * Says plainly what Free keeps (the same 2 accounts) and what it loses (no
 * more unlimited posts, and analytics move to the paid plans), then that
 * nobody has to do anything: everyone starts on a 14-day Pro trial.
 */
const COPY = {
  en: {
    subject: `Antwork pricing is changing on ${EFFECTIVE.en}`,
    preheader: `Three plans, and ${PLANS.trialDays} days of Pro for everyone.`,
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    lead: `On ${EFFECTIVE.en} Antwork moves to three plans, and I want you to hear it from me first.`,
    free: `Free: ${F.accounts} social accounts, as now, and ${F.postsPerMonth} posts a month. Analytics move to the paid plans.`,
    paid: `Pro: $${usd(B.monthlyUsd)} a month or $${usd(B.yearlyUsd)} a year, for ${B.accounts} accounts, unlimited posts and analytics. Business: $${usd(Z.monthlyUsd)} a month or $${usd(Z.yearlyUsd)} a year, for ${Z.accounts} accounts, and $${usd(Z.extraAccountMonthlyUsd)} a month for each one after that.`,
    trial: `You do not need to do anything. On ${EFFECTIVE.en} your account starts a ${PLANS.trialDays}-day Pro trial, no card. After that it stays on Free unless you choose a plan, and if you have more than ${F.accounts} accounts the newest ones are paused, not deleted.`,
    cta: 'See the plans',
    reply: 'Questions or a case this does not fit? Reply, I read every one.',
    reason: 'You get this because you have an Antwork account and its pricing is changing.',
  },
  es: {
    subject: `Los precios de Antwork cambian el ${EFFECTIVE.es}`,
    preheader: `Tres planes, y ${PLANS.trialDays} días de Pro para todos.`,
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    lead: `El ${EFFECTIVE.es} Antwork pasa a tres planes, y quiero que lo sepas por mí primero.`,
    free: `Gratuito: ${F.accounts} cuentas sociales, como ahora, y ${F.postsPerMonth} posts al mes. Las analíticas pasan a los planes de pago.`,
    paid: `Pro: ${usd(B.monthlyUsd)} $ al mes o ${usd(B.yearlyUsd)} $ al año, por ${B.accounts} cuentas, posts ilimitados y analíticas. Business: ${usd(Z.monthlyUsd)} $ al mes o ${usd(Z.yearlyUsd)} $ al año, por ${Z.accounts} cuentas, y ${usd(Z.extraAccountMonthlyUsd)} $ al mes por cada una adicional.`,
    trial: `No tienes que hacer nada. El ${EFFECTIVE.es} tu cuenta empieza una prueba de Pro de ${PLANS.trialDays} días, sin tarjeta. Después sigue en el plan gratuito salvo que elijas un plan, y si tienes más de ${F.accounts} cuentas las más recientes se pausan, no se borran.`,
    cta: 'Ver los planes',
    reply: '¿Dudas o un caso que no encaja? Responde, leo todos.',
    reason: 'Recibes esto porque tienes una cuenta de Antwork y sus precios cambian.',
  },
}

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  const url = withUtm(`https://antwork.io${locale === 'es' ? '/es' : ''}/pricing`, { campaign: CAMPAIGN, content: 'see-plans' })
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailText(c.greeting),
      emailText(c.lead),
      emailText(c.free),
      emailText(c.paid),
      emailText(c.trial),
      emailButton(url, c.cta),
      emailText(c.reply, { last: true }),
    ].join('\n'),
    text: [c.greeting, '', c.lead, '', c.free, '', c.paid, '', c.trial, '', `${c.cta}: ${url}`, '', c.reply].join('\n'),
  }
}

export const pricingChangeNotice: LifecycleEmail = {
  key: 'pricing-change-notice',
  name: 'Billing — pricing change notice (existing users)',
  target: { kind: 'unpublished' },
  ...bilingualEmail({ en: render('en'), es: render('es') }, { campaign: CAMPAIGN }),
}
