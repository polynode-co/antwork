import { emailEyebrow, emailHeading, emailHero, emailText } from '../../email-layout'
import type { Locale } from './blocks'
import { emailActions, emailActionsText, emailTag, noticePanel, panelText } from './notice-blocks'
import { bilingualEmail, liquidGreeting, withUtm, type LocalizedEmail } from './shell'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'autopilot-run-missed'

/** Set on the event by `routineAlertProps` (`src/lib/routines/alert-props.ts`). */
const NAME = '{{ event.properties.routine_name }}'
const REASON = 'event.properties.reason'

const AI = { en: '{{ ai }}', es: '{{ ai }}' }
const assignAi = (fallback: string) => `{% assign ai = event.properties.ai_name | default: '${fallback}' %}`

/** Why the run did not happen, in words the reader can act on. One branch per reason Antwork records. */
const REASONS: Record<Locale, Array<[string[], string]>> = {
  en: [
    [['never_started'], `${AI.en} never started it. Its scheduled task may be switched off, or ${AI.en} lost its connection to Antwork.`],
    [['no_callback'], `Antwork started it in ${AI.en}, but ${AI.en} never got to work on it.`],
    [['token_invalid', 'token_unreadable'], 'The Claude routine’s API token was revoked or regenerated. Generate a new one in Claude and paste it under Check setup.'],
    [['routine_paused_or_bad_request'], 'The routine is paused in Claude, so Claude refused to start it. Turn it back on in Claude.'],
    [['routine_not_found'], 'The Claude routine no longer exists. Create it again in Claude and paste its new URL and token under Check setup.'],
    [['no_access'], 'Claude refused: starting routines needs Claude Code on the web, on a Pro plan or higher.'],
    [['no_subscriptions'], 'ChatGPT is no longer listening for this routine. In a ChatGPT Work chat, ask it again to run your Antwork routine when it is due.'],
    [['no_endpoints'], 'No webhook endpoint listens for routine.due. Add one under Developer, Webhooks.'],
    [['requires_upgrade'], 'Starting a routine by webhook is part of every paid plan.'],
  ],
  es: [
    [['never_started'], `${AI.es} no llegó a iniciarla. Puede que su tarea programada esté desactivada o que ${AI.es} haya perdido la conexión con Antwork.`],
    [['no_callback'], `Antwork la inició en ${AI.es}, pero ${AI.es} nunca se puso con ella.`],
    [['token_invalid', 'token_unreadable'], 'El token de API de la rutina de Claude se revocó o se regeneró. Genera uno nuevo en Claude y pégalo en Revisar configuración.'],
    [['routine_paused_or_bad_request'], 'La rutina está en pausa en Claude, así que Claude se negó a iniciarla. Vuelve a activarla en Claude.'],
    [['routine_not_found'], 'La rutina de Claude ya no existe. Créala de nuevo en Claude y pega su nueva URL y token en Revisar configuración.'],
    [['no_access'], 'Claude lo rechazó: iniciar rutinas necesita Claude Code en la web, con un plan Pro o superior.'],
    [['no_subscriptions'], 'ChatGPT ya no está pendiente de esta rutina. En un chat de Work de ChatGPT, pídele otra vez que ejecute tu rutina de Antwork cuando toque.'],
    [['no_endpoints'], 'Ningún webhook escucha routine.due. Añade uno en Desarrolladores, Webhooks.'],
    [['requires_upgrade'], 'Iniciar una rutina por webhook está incluido en todos los planes de pago.'],
  ],
}
const OTHER: Record<Locale, string> = {
  en: `Antwork couldn’t reach ${AI.en} in time. Run it now from Autopilot, and if it happens again, reply and Iker will look into it.`,
  es: `Antwork no pudo llegar a ${AI.es} a tiempo. Ejecútala ahora desde Piloto automático y, si vuelve a pasar, responde e Iker lo mirará.`,
}

/** A Liquid `case` over the event's reason. */
function reasonLiquid(locale: Locale): string {
  const whens = REASONS[locale].map(([codes, text]) => `{% when ${codes.map((c) => `'${c}'`).join(', ')} %}${text}`).join('')
  return `{% case ${REASON} %}${whens}{% else %}${OTHER[locale]}{% endcase %}`
}

const DUE: Record<Locale, string> = {
  en: '{% if event.properties.due_label_en != blank %}on {{ event.properties.due_label_en }}{% else %}just now{% endif %}',
  es: '{% if event.properties.due_label_es != blank %}el {{ event.properties.due_label_es }}{% else %}ahora{% endif %}',
}
const DUE_SHORT: Record<Locale, string> = {
  en: '{% if event.properties.due_label_en != blank %}was due {{ event.properties.due_label_en }}{% else %}was due just now{% endif %}',
  es: '{% if event.properties.due_label_es != blank %}tocaba el {{ event.properties.due_label_es }}{% else %}tocaba ahora{% endif %}',
}

const COPY = {
  en: {
    eyebrow: 'Autopilot',
    subject: `Your autopilot routine “${NAME}” didn’t run`,
    heading: `Your routine “${NAME}” didn’t run`,
    preheader: 'Here is why, and how to get it going again.',
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    lead: `your autopilot routine <strong>${NAME}</strong> was due ${DUE.en}, but it didn’t run. On the Autopilot page you can run it now or check its setup.`,
    tag: 'didn’t run',
    cta: 'Open Autopilot',
    helpLink: 'Why a routine didn’t run',
    human: 'Something else going on? Reply and tell me. It goes to Iker, who reads every one.',
    reason: 'You get this because one of your Antwork autopilot routines did not run.',
    fallbackAi: 'your AI',
  },
  es: {
    eyebrow: 'Piloto automático',
    subject: `Tu rutina del piloto automático «${NAME}» no se ejecutó`,
    heading: `Tu rutina «${NAME}» no se ejecutó`,
    preheader: 'Aquí tienes el motivo y cómo volver a ponerla en marcha.',
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    lead: `tu rutina del piloto automático <strong>${NAME}</strong> tocaba ${DUE.es}, pero no se ejecutó. En la página de Piloto automático puedes ejecutarla ahora o revisar su configuración.`,
    tag: 'no se ejecutó',
    cta: 'Abrir Piloto automático',
    helpLink: 'Por qué no se ejecutó una rutina',
    human: '¿Pasa otra cosa? Responde y cuéntamelo. Le llega a Iker, que los lee todos.',
    reason: 'Recibes esto porque una de tus rutinas del piloto automático de Antwork no se ejecutó.',
    fallbackAi: 'tu IA',
  },
}

/** The troubleshooting page that walks through every reason above. */
function helpLink(locale: Locale): string {
  return withUtm(`https://antwork.io${locale === 'es' ? '/es' : ''}/docs/troubleshooting/autopilot`, {
    campaign: CAMPAIGN,
    content: 'troubleshooting',
  })
}

function autopilotLink(locale: Locale): string {
  return withUtm(`https://antwork.io${locale === 'es' ? '/es' : ''}/workspace/{{ event.properties.workspace_id }}/routines`, {
    campaign: CAMPAIGN,
    content: 'open-autopilot',
  })
}

const plain = (html: string) => html.replace(/<[^>]+>/g, '')

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  const button = { href: autopilotLink(locale), label: c.cta }
  const help = { href: helpLink(locale), label: c.helpLink }
  const why = `${assignAi(c.fallbackAi)}${reasonLiquid(locale)}`
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailEyebrow(c.eyebrow),
      emailHeading(c.heading),
      emailText(`${c.greeting} ${c.lead}`),
      noticePanel({
        head: `${NAME} · ${DUE_SHORT[locale]}`,
        tag: emailTag(c.tag, 'danger'),
        body: panelText(why, { last: true }),
      }),
      emailActions(button, help),
    ].join('\n'),
    text: [c.heading, '', plain(`${c.greeting} ${c.lead}`), '', why, '', emailActionsText(button, help)].join('\n'),
  }
}

/**
 * Sent when an Autopilot routine did not run: `routine_run_missed` (the user's
 * AI never started it, or never answered Antwork's start) or
 * `routine_fire_failed` (Antwork could not start it: token revoked, routine
 * paused in Claude, no ChatGPT subscription, …). The events carry the
 * routine's name, the AI and the reason (`routineAlertProps`), so the email
 * says what to fix. Masked to one per routine per day, so a routine that keeps
 * failing does not send one a run.
 *
 * The workflow was created as a draft on 2026-11-09; it sends nothing until it
 * is enabled in PostHog, after the Autopilot branch (#2545) ships.
 */
export const routineMissed: LifecycleEmail = {
  key: 'routine-missed',
  name: 'Autopilot — routine did not run',
  target: {
    kind: 'hog_flow_action',
    id: '01a1bfb6-5df4-0000-2e52-1efc405bb4b1',
    actionId: 'email_routine_missed',
  },
  sender: 'antwork',
  ...bilingualEmail(
    { en: render('en'), es: render('es') },
    {
      campaign: CAMPAIGN,
      kind: 'system',
      hero: emailHero('routine-missed', 'A routine that missed its slot'),
      human: { en: COPY.en.human, es: COPY.es.human },
    }
  ),
}
