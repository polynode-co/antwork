import { emailButton, emailText } from '../../email-layout'
import type { Locale } from './blocks'
import { bilingualEmail, homeLink, liquidGreeting, upgradeLink, type LocalizedEmail } from './shell'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'pro-trial-ended'

/** `pro_trial_ended` from the trial sweep (`billing/pro-trial-sweep.ts`). */
const P = 'event.properties'

const COPY = {
  en: {
    subject: 'You are on Antwork Free now',
    preheader: '3 accounts and 10 posts a month, still free.',
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    lead: 'Your Pro trial has ended and your account is on Free: 3 accounts and 10 posts a month, at no cost.',
    paused: '{% if ' + P + '.accounts_paused > 0 %}{{ ' + P + '.accounts_paused }} of your newest accounts are paused. They stay connected; choose which 3 stay active on the Connections page, or upgrade to bring them all back.{% endif %}',
    cta: 'Upgrade to Pro',
    manage: 'Choose your accounts',
    reason: 'You get this because your Antwork Pro trial ended.',
  },
  es: {
    subject: 'Ya estás en Antwork gratuito',
    preheader: '3 cuentas y 10 posts al mes, sin coste.',
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    lead: 'Tu prueba de Pro ha terminado y tu cuenta está en el plan gratuito: 3 cuentas y 10 posts al mes, sin coste.',
    paused: '{% if ' + P + '.accounts_paused > 0 %}{{ ' + P + '.accounts_paused }} de tus cuentas más recientes están en pausa. Siguen conectadas; elige qué 3 siguen activas en la página de Conexiones, o mejora el plan para recuperarlas todas.{% endif %}',
    cta: 'Pasar a Pro',
    manage: 'Elegir tus cuentas',
    reason: 'Recibes esto porque terminó tu prueba de Antwork Pro.',
  },
}

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  const upgrade = upgradeLink(locale, { campaign: CAMPAIGN, content: 'upgrade' })
  const manage = homeLink(locale, 'connections', { campaign: CAMPAIGN, content: 'choose-accounts' })
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailText(c.greeting),
      emailText(c.lead),
      emailText(c.paused),
      emailButton(upgrade, c.cta),
      emailText(`<a href="${manage}">${c.manage}</a>`, { last: true }),
    ].join('\n'),
    text: [c.greeting, '', c.lead, '', c.paused, '', `${c.cta}: ${upgrade}`, `${c.manage}: ${manage}`].join('\n'),
  }
}

/** Sent on `pro_trial_ended`, once the trial sweep has moved the user to Free. */
export const proTrialEnded: LifecycleEmail = {
  key: 'pro-trial-ended',
  name: 'Billing — Pro trial ended',
  target: { kind: 'unpublished' },
  ...bilingualEmail({ en: render('en'), es: render('es') }, { campaign: CAMPAIGN }),
}
