import { emailButton, emailHeading, emailText } from '../../email-layout'
import type { Locale } from './blocks'
import { bilingualEmail, liquidGreeting, type LocalizedEmail } from './shell'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'manager-nudge'
/** Empty days the run would cover, from the `manager_nudge_due` event. */
const EMPTY = '{{ event.properties.empty_days }}'
/** `/api/manager/open?…`: opens the user's AI with the run prompt in the chat. */
const OPEN_URL = '{{ event.properties.open_url }}'

const COPY = {
  en: {
    subject: `${EMPTY} empty days to fill`,
    preheader: 'One click opens your AI with the drafting prompt ready.',
    heading: 'Time to fill the coming days',
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    body: `You have ${EMPTY} days with nothing scheduled before your next reminder. The button opens your AI with the Antwork manager prompt already in the chat: send it, and it drafts posts for those days in each account's voice. Nothing goes out until you approve it.`,
    cta: 'Open my AI',
    reply: 'If the timing is wrong, change it on Home in Antwork, or reply and tell me.',
    reason: 'You get this because you turned on manager reminders in Antwork.',
  },
  es: {
    subject: `${EMPTY} días vacíos por llenar`,
    preheader: 'Un clic abre tu IA con el prompt listo.',
    heading: 'Toca llenar los próximos días',
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    body: `Tienes ${EMPTY} días sin nada programado antes de tu próximo recordatorio. El botón abre tu IA con el prompt del gestor de Antwork ya en el chat: envíalo y redactará posts para esos días con la voz de cada cuenta. No se publica nada hasta que lo apruebes.`,
    cta: 'Abrir mi IA',
    reply: 'Si el horario no te va bien, cámbialo en Inicio en Antwork, o responde y cuéntamelo.',
    reason: 'Recibes esto porque activaste los recordatorios del gestor en Antwork.',
  },
}

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailHeading(c.heading),
      emailText(c.greeting),
      emailText(c.body),
      emailButton(OPEN_URL, c.cta),
      emailText(c.reply, { last: true }),
    ].join('\n'),
    text: [c.heading, '', c.greeting, '', c.body, '', `${c.cta}: ${OPEN_URL}`, '', c.reply].join('\n'),
  }
}

/**
 * The manager's reminder (`manager_nudge_due`, from the hourly manager-digest
 * cron), for users whose AI cannot run the manager on a schedule. The user
 * chose the days and time, so it is a service email: a marketing unsubscribe
 * does not stop it; turning the reminder off on Home does.
 */
export const managerNudge: LifecycleEmail = {
  key: 'manager-nudge',
  name: 'Service — manager reminder',
  // Wire once the workflow exists in PostHog (trigger: manager_nudge_due).
  target: { kind: 'unpublished' },
  ...bilingualEmail({ en: render('en'), es: render('es') }, { campaign: CAMPAIGN, unsubscribe: false }),
}
