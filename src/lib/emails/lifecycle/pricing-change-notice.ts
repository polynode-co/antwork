import { emailButton, emailText } from '../../email-layout'
import type { Locale } from './blocks'
import { bilingualEmail, liquidGreeting, withUtm, type LocalizedEmail } from './shell'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'pricing-change-notice'

/**
 * The day existing users move to the Free/Pro plans (`scripts/migrate-to-plans.js`).
 * CONFIRM BEFORE SENDING: it must be at least 30 days after this email goes out.
 */
const EFFECTIVE = { en: 'November 25', es: '25 de noviembre' } as const

/**
 * The 30-day notice to existing users (pricing v2, step 8). Sent once, as a
 * PostHog broadcast to people with no live subscription; the $5-per-account
 * payer, comps and legacy paid plans are not moved and do not get it.
 *
 * Leads with what gets better (3 free accounts instead of 2), states the new
 * limit plainly (10 posts a month on Free), and says that nobody has to do
 * anything: everyone starts the new plans on a 14-day Pro trial.
 */
const COPY = {
  en: {
    subject: `Antwork pricing is changing on ${EFFECTIVE.en}`,
    preheader: '3 free accounts instead of 2, and a 14-day Pro trial for everyone.',
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    lead: `On ${EFFECTIVE.en} Antwork moves to two plans, and I want you to hear it from me first.`,
    free: 'Free: 3 social accounts (up from 2) and 10 posts a month, at no cost.',
    pro: 'Pro: $19 a month or $190 a year, for up to 10 accounts and unlimited posts. Each account after 10 is $3 a month.',
    trial: `You do not need to do anything. On ${EFFECTIVE.en} your account starts a 14-day Pro trial, no card. After that it stays on Free unless you choose Pro, and if you have more than 3 accounts the newest ones are paused, not deleted.`,
    cta: 'See the plans',
    reply: 'Questions or a case this does not fit? Reply, I read every one.',
    reason: 'You get this because you have an Antwork account and its pricing is changing.',
  },
  es: {
    subject: `Los precios de Antwork cambian el ${EFFECTIVE.es}`,
    preheader: '3 cuentas gratis en lugar de 2, y 14 días de Pro para todos.',
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    lead: `El ${EFFECTIVE.es} Antwork pasa a dos planes, y quiero que lo sepas por mí primero.`,
    free: 'Gratuito: 3 cuentas sociales (antes 2) y 10 posts al mes, sin coste.',
    pro: 'Pro: 19 $ al mes o 190 $ al año, hasta 10 cuentas y posts ilimitados. Cada cuenta a partir de la 10 cuesta 3 $ al mes.',
    trial: `No tienes que hacer nada. El ${EFFECTIVE.es} tu cuenta empieza una prueba de Pro de 14 días, sin tarjeta. Después sigue en el plan gratuito salvo que elijas Pro, y si tienes más de 3 cuentas las más recientes se pausan, no se borran.`,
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
      emailText(c.pro),
      emailText(c.trial),
      emailButton(url, c.cta),
      emailText(c.reply, { last: true }),
    ].join('\n'),
    text: [c.greeting, '', c.lead, '', c.free, '', c.pro, '', c.trial, '', `${c.cta}: ${url}`, '', c.reply].join('\n'),
  }
}

export const pricingChangeNotice: LifecycleEmail = {
  key: 'pricing-change-notice',
  name: 'Billing — pricing change notice (existing users)',
  target: { kind: 'unpublished' },
  ...bilingualEmail({ en: render('en'), es: render('es') }, { campaign: CAMPAIGN }),
}
