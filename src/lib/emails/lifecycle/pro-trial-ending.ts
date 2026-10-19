import { emailButton, emailText } from '../../email-layout'
import type { Locale } from './blocks'
import { bilingualEmail, liquidGreeting, upgradeLink, type LocalizedEmail } from './shell'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'pro-trial-ending'

/** What the trial sweep measured (`pro_trial_ending`, `billing/pro-trial-sweep.ts`). */
const P = 'event.properties'

/**
 * Day 10 of the 14-day Pro trial. Names what the reader actually used, against
 * what Free keeps, so the choice is about their own account rather than a
 * feature list. Accounts above Free's 3 get a line saying exactly what happens
 * to them; under it, the line is left out.
 */
const COPY = {
  en: {
    subject: 'Your Pro trial ends in {{ ' + P + '.days_left }} days',
    preheader: 'Here is what you used, and what Free keeps.',
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    lead: 'Your 14-day Pro trial ends in {{ ' + P + '.days_left }} days.',
    used: 'This month you have scheduled or published {{ ' + P + '.posts_this_month }} posts, and you have {{ ' + P + '.accounts }} accounts connected.',
    free: 'Free keeps 3 accounts and {{ ' + P + '.free_posts_per_month }} posts a month. Pro is $19 a month ($190 a year) for up to 10 accounts and unlimited posts.',
    paused: '{% if ' + P + '.accounts_over_free > 0 %}On Free, your {{ ' + P + '.accounts_over_free }} newest accounts are paused: they stay connected but stop publishing until you upgrade or choose which 3 stay active.{% endif %}',
    cta: 'Keep Pro',
    alt: 'Happy on Free? You do not need to do anything.',
    reason: 'You get this because your Antwork Pro trial is ending.',
  },
  es: {
    subject: 'Tu prueba de Pro termina en {{ ' + P + '.days_left }} días',
    preheader: 'Esto es lo que has usado y lo que mantiene el plan gratuito.',
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    lead: 'Tu prueba de Pro de 14 días termina en {{ ' + P + '.days_left }} días.',
    used: 'Este mes has programado o publicado {{ ' + P + '.posts_this_month }} posts, y tienes {{ ' + P + '.accounts }} cuentas conectadas.',
    free: 'El plan gratuito mantiene 3 cuentas y {{ ' + P + '.free_posts_per_month }} posts al mes. Pro cuesta 19 $ al mes (190 $ al año) por hasta 10 cuentas y posts ilimitados.',
    paused: '{% if ' + P + '.accounts_over_free > 0 %}En el plan gratuito, tus {{ ' + P + '.accounts_over_free }} cuentas más recientes se pausan: siguen conectadas pero dejan de publicar hasta que mejores el plan o elijas qué 3 siguen activas.{% endif %}',
    cta: 'Seguir con Pro',
    alt: '¿Te basta el plan gratuito? No tienes que hacer nada.',
    reason: 'Recibes esto porque tu prueba de Antwork Pro está terminando.',
  },
}

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  const url = upgradeLink(locale, { campaign: CAMPAIGN, content: 'keep-pro' })
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailText(c.greeting),
      emailText(c.lead),
      emailText(c.used),
      emailText(c.free),
      emailText(c.paused),
      emailButton(url, c.cta),
      emailText(c.alt, { last: true }),
    ].join('\n'),
    text: [c.greeting, '', c.lead, '', c.used, '', c.free, '', c.paused, '', `${c.cta}: ${url}`, '', c.alt].join(
      '\n'
    ),
  }
}

/** Sent on `pro_trial_ending`, which the daily trial sweep fires 4 days before the end. */
export const proTrialEnding: LifecycleEmail = {
  key: 'pro-trial-ending',
  name: 'Billing — Pro trial ending',
  target: { kind: 'unpublished' },
  ...bilingualEmail({ en: render('en'), es: render('es') }, { campaign: CAMPAIGN }),
}
