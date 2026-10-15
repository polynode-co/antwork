import { emailButton, emailHeading, emailText } from '../../email-layout'
import type { Locale } from './blocks'
import { bilingualEmail, homeLink, liquidGreeting, type LocalizedEmail } from './shell'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'manager-drafts-ready'
/** How many drafts the run left, from the `manager_drafts_ready` event. */
const COUNT = '{{ event.properties.drafts }}'

const COPY = {
  en: {
    subject: `${COUNT} drafts are ready for next week`,
    preheader: 'Read them, change anything that is off, and schedule the ones you like.',
    heading: 'Your drafts for next week are ready',
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    body: `Your Antwork manager drafted ${COUNT} posts for the coming week, each in its account's own voice. Read them, change anything that is off, and schedule the ones you like. Nothing goes out until you do.`,
    cta: 'Review your drafts',
    reply: 'If the drafts miss the mark, reply and tell me how. I read every one.',
    reason: 'You get this because you set up the Antwork manager in your AI.',
  },
  es: {
    subject: `${COUNT} borradores listos para la próxima semana`,
    preheader: 'Léelos, cambia lo que no te convenza y programa los que te gusten.',
    heading: 'Tus borradores de la próxima semana están listos',
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    body: `Tu gestor de Antwork ha preparado ${COUNT} posts para la próxima semana, cada uno con la voz de su cuenta. Léelos, cambia lo que no te convenza y programa los que te gusten. No se publica nada hasta que tú lo hagas.`,
    cta: 'Revisar borradores',
    reply: 'Si los borradores no aciertan, responde y cuéntame por qué. Leo todos.',
    reason: 'Recibes esto porque configuraste el gestor de Antwork en tu IA.',
  },
}

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  // `status=draft` opens the Drafts tab; /home forwards it (home/page.tsx).
  const draftsUrl = `${homeLink(locale, 'posts', { campaign: CAMPAIGN, content: 'review' })}&status=draft`
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailHeading(c.heading),
      emailText(c.greeting),
      emailText(c.body),
      emailButton(draftsUrl, c.cta),
      emailText(c.reply, { last: true }),
    ].join('\n'),
    text: [c.heading, '', c.greeting, '', c.body, '', `${c.cta}: ${draftsUrl}`, '', c.reply].join('\n'),
  }
}

/**
 * Sent when an always-on manager run finishes (`manager_drafts_ready`, from
 * the hourly manager-digest cron). The user asked for it by setting up the
 * manager, and it carries the one action that makes the manager worth having:
 * reviewing what it drafted. Service, not marketing, so a marketing
 * unsubscribe does not stop it.
 */
export const managerDraftsReady: LifecycleEmail = {
  key: 'manager-drafts-ready',
  name: 'Service — manager drafts ready',
  // Wire once the workflow exists in PostHog (trigger: manager_drafts_ready).
  target: { kind: 'unpublished' },
  ...bilingualEmail({ en: render('en'), es: render('es') }, { campaign: CAMPAIGN, unsubscribe: false }),
}
