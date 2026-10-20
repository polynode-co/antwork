import { emailButton, emailText } from '../../email-layout'
import { PLANS } from '../../billing/entitlements'
import { usd } from '../../billing/plan-copy-vars'
import type { Locale } from './blocks'
import { bilingualEmail, liquidGreeting, upgradeLink, type LocalizedEmail } from './shell'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'pro-trial-ending'

/** What the trial sweep measured (`pro_trial_ending`, `billing/pro-trial-sweep.ts`). */
const P = 'event.properties'

const F = PLANS.free
const B = PLANS.builder
const Z = PLANS.business

/**
 * Day 10 of the 14-day trial (Pro's limits). Names what the reader
 * actually used, against what Free keeps, so the choice is about their own
 * account rather than a feature list. Accounts above Free's 2 get a line
 * saying exactly what happens to them; under it, the line is left out.
 */
const COPY = {
  en: {
    subject: 'Your Antwork trial ends in {{ ' + P + '.days_left }} days',
    preheader: 'Here is what you used, and what Free keeps.',
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    lead: `Your ${PLANS.trialDays}-day trial ends in {{ ` + P + '.days_left }} days.',
    used: 'This month you have scheduled or published {{ ' + P + '.posts_this_month }} posts, and you have {{ ' + P + '.accounts }} accounts connected.',
    free: `Free keeps ${F.accounts} accounts and {{ ` + P + `.free_posts_per_month }} posts a month, without analytics. Pro is $${usd(B.monthlyUsd)} a month ($${usd(B.yearlyUsd)} a year) for ${B.accounts} accounts, unlimited posts and analytics. Business is $${usd(Z.monthlyUsd)} a month for ${Z.accounts} accounts.`,
    paused: '{% if ' + P + `.accounts_over_free > 0 %}On Free, your {{ ` + P + `.accounts_over_free }} newest accounts are paused: they stay connected but stop publishing until you upgrade or choose which ${F.accounts} stay active.{% endif %}`,
    cta: 'Pick a plan',
    alt: 'Happy on Free? You do not need to do anything.',
    reason: 'You get this because your Antwork trial is ending.',
  },
  es: {
    subject: 'Tu prueba de Antwork termina en {{ ' + P + '.days_left }} días',
    preheader: 'Esto es lo que has usado y lo que mantiene el plan gratuito.',
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    lead: `Tu prueba de ${PLANS.trialDays} días termina en {{ ` + P + '.days_left }} días.',
    used: 'Este mes has programado o publicado {{ ' + P + '.posts_this_month }} posts, y tienes {{ ' + P + '.accounts }} cuentas conectadas.',
    free: `El plan gratuito mantiene ${F.accounts} cuentas y {{ ` + P + `.free_posts_per_month }} posts al mes, sin analíticas. Pro cuesta ${usd(B.monthlyUsd)} $ al mes (${usd(B.yearlyUsd)} $ al año) por ${B.accounts} cuentas, posts ilimitados y analíticas. Business cuesta ${usd(Z.monthlyUsd)} $ al mes por ${Z.accounts} cuentas.`,
    paused: '{% if ' + P + `.accounts_over_free > 0 %}En el plan gratuito, tus {{ ` + P + `.accounts_over_free }} cuentas más recientes se pausan: siguen conectadas pero dejan de publicar hasta que mejores el plan o elijas qué ${F.accounts} siguen activas.{% endif %}`,
    cta: 'Elegir un plan',
    alt: '¿Te basta el plan gratuito? No tienes que hacer nada.',
    reason: 'Recibes esto porque tu prueba de Antwork está terminando.',
  },
}

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  const url = upgradeLink(locale, { campaign: CAMPAIGN, content: 'pick-plan' })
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
  name: 'Billing — trial ending',
  target: { kind: 'unpublished' },
  ...bilingualEmail({ en: render('en'), es: render('es') }, { campaign: CAMPAIGN }),
}
