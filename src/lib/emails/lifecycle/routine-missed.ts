import { emailEyebrow, emailHeading, emailHero, emailText } from '../../email-layout'
import type { Locale } from './blocks'
import { emailActions, emailActionsText, emailTag, noticePanel, panelText } from './notice-blocks'
import { bilingualEmail, liquidGreeting, withUtm, type LocalizedEmail } from './shell'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'autopilot-run-missed'

/**
 * Where one routine's fields are: the event itself (the latest routine, which
 * the one-routine copy reads), or the loop variable over `routines[]`. Both
 * set by `digestProps` (`src/lib/routines/miss-digest.ts`) from `routineAlertProps`.
 */
type Src = 'event.properties' | 'r'
const ONE: Src = 'event.properties'
const EACH: Src = 'r'

const name = (src: Src) => `{{ ${src}.routine_name }}`
const COUNT = '{{ event.properties.routines_count }}'
/** More than one routine missed: the list. Older events without the count read as one. */
const MANY = 'event.properties.routines_count > 1'
const many = (several: string, one: string) => `{% if ${MANY} %}${several}{% else %}${one}{% endif %}`

const AI = { en: '{{ ai }}', es: '{{ ai }}' }
const assignAi = (src: Src, fallback: string) => `{% assign ai = ${src}.ai_name | default: '${fallback}' %}`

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

/** A Liquid `case` over one routine's reason. */
function reasonLiquid(src: Src, locale: Locale): string {
  const whens = REASONS[locale].map(([codes, text]) => `{% when ${codes.map((c) => `'${c}'`).join(', ')} %}${text}`).join('')
  return `{% case ${src}.reason %}${whens}{% else %}${OTHER[locale]}{% endcase %}`
}

const due = (src: Src, locale: Locale) =>
  locale === 'en'
    ? `{% if ${src}.due_label_en != blank %}on {{ ${src}.due_label_en }}{% else %}just now{% endif %}`
    : `{% if ${src}.due_label_es != blank %}el {{ ${src}.due_label_es }}{% else %}ahora{% endif %}`
const dueShort = (src: Src, locale: Locale) =>
  locale === 'en'
    ? `{% if ${src}.due_label_en != blank %}was due {{ ${src}.due_label_en }}{% else %}was due just now{% endif %}`
    : `{% if ${src}.due_label_es != blank %}tocaba el {{ ${src}.due_label_es }}{% else %}tocaba ahora{% endif %}`
/** A routine that missed more than one due time since the last email says how many. */
const times = (src: Src, locale: Locale) =>
  `{% if ${src}.missed_count > 1 %} · {{ ${src}.missed_count }} ${locale === 'en' ? 'times' : 'veces'}{% endif %}`

const COPY = {
  en: {
    eyebrow: 'Autopilot',
    subject: many(`${COUNT} of your autopilot routines didn’t run`, `Your autopilot routine “${name(ONE)}” didn’t run`),
    heading: many(`${COUNT} of your routines didn’t run`, `Your routine “${name(ONE)}” didn’t run`),
    preheader: many('Here is why each one missed, and how to get them going again.', 'Here is why, and how to get it going again.'),
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    lead: many(
      `${COUNT} of your autopilot routines didn’t run when they were due. Here is each one and why. On the Autopilot page you can run them now or check their setup.`,
      `your autopilot routine <strong>${name(ONE)}</strong> was due ${due(ONE, 'en')}, but it didn’t run. On the Autopilot page you can run it now or check its setup.`
    ),
    tag: 'didn’t run',
    cta: 'Open Autopilot',
    helpLink: 'Why a routine didn’t run',
    human: 'Something else going on? Reply and tell me. It goes to Iker, who reads every one.',
    reason: many(
      'You get this because some of your Antwork autopilot routines did not run. It comes at most once a day.',
      'You get this because one of your Antwork autopilot routines did not run. It comes at most once a day.'
    ),
    fallbackAi: 'your AI',
  },
  es: {
    eyebrow: 'Piloto automático',
    subject: many(`${COUNT} de tus rutinas del piloto automático no se ejecutaron`, `Tu rutina del piloto automático «${name(ONE)}» no se ejecutó`),
    heading: many(`${COUNT} de tus rutinas no se ejecutaron`, `Tu rutina «${name(ONE)}» no se ejecutó`),
    preheader: many('Aquí tienes el motivo de cada una y cómo volver a ponerlas en marcha.', 'Aquí tienes el motivo y cómo volver a ponerla en marcha.'),
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    lead: many(
      `${COUNT} de tus rutinas del piloto automático no se ejecutaron cuando tocaba. Aquí tienes cada una y el motivo. En la página de Piloto automático puedes ejecutarlas ahora o revisar su configuración.`,
      `tu rutina del piloto automático <strong>${name(ONE)}</strong> tocaba ${due(ONE, 'es')}, pero no se ejecutó. En la página de Piloto automático puedes ejecutarla ahora o revisar su configuración.`
    ),
    tag: 'no se ejecutó',
    cta: 'Abrir Piloto automático',
    helpLink: 'Por qué no se ejecutó una rutina',
    human: '¿Pasa otra cosa? Responde y cuéntamelo. Le llega a Iker, que los lee todos.',
    reason: many(
      'Recibes esto porque algunas de tus rutinas del piloto automático de Antwork no se ejecutaron. Llega como mucho una vez al día.',
      'Recibes esto porque una de tus rutinas del piloto automático de Antwork no se ejecutó. Llega como mucho una vez al día.'
    ),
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

/** Why one routine missed: the AI it runs on, then the reason in words. */
const why = (src: Src, locale: Locale) => `${assignAi(src, COPY[locale].fallbackAi)}${reasonLiquid(src, locale)}`

/** One routine's panel: name, when it was due, and why. */
function routinePanel(src: Src, locale: Locale): string {
  return noticePanel({
    head: `${name(src)} · ${dueShort(src, locale)}${times(src, locale)}`,
    tag: emailTag(COPY[locale].tag, 'danger'),
    body: panelText(why(src, locale), { last: true }),
  })
}

/** Every routine in the digest, latest miss first. */
const eachRoutine = (body: string) => `{% for r in event.properties.routines %}${body}{% endfor %}`

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  const button = { href: autopilotLink(locale), label: c.cta }
  const help = { href: helpLink(locale), label: c.helpLink }
  const listText = eachRoutine(`${name(EACH)} · ${dueShort(EACH, locale)}${times(EACH, locale)}\n${why(EACH, locale)}\n\n`)
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailEyebrow(c.eyebrow),
      emailHeading(c.heading),
      emailText(`${c.greeting} ${c.lead}`),
      many(eachRoutine(routinePanel(EACH, locale)), routinePanel(ONE, locale)),
      emailActions(button, help),
    ].join('\n'),
    text: [
      c.heading,
      '',
      plain(`${c.greeting} ${c.lead}`),
      '',
      many(listText, `${why(ONE, locale)}\n\n`) + emailActionsText(button, help),
    ].join('\n'),
  }
}

/**
 * Sent when Autopilot routines did not run, at most once a day per person:
 * the workflow triggers on `routine_missed_digest`, which the hourly check
 * captures for someone whose routines missed since their last one
 * (`src/lib/routines/miss-digest.ts`). Each listed routine carries its name,
 * the AI and the reason (`routineAlertProps`), so the email says what to fix
 * for each. One routine reads as a single notice; several as a list of panels
 * under one button. The per-miss `routine_run_missed` / `routine_fire_failed`
 * events stay for counting and send nothing.
 *
 * The workflow's trigger and mask are its `workflow` below, which the sync on
 * the prd deploy writes, like the copy: `routine_missed_digest`, masked on
 * `{person.id}` for 24 h.
 */
export const routineMissed: LifecycleEmail = {
  key: 'routine-missed',
  name: 'Autopilot — routine did not run',
  target: {
    kind: 'hog_flow_action',
    id: '01a1bfb6-5df4-0000-2e52-1efc405bb4b1',
    actionId: 'email_routine_missed',
  },
  workflow: {
    trigger: {
      type: 'event',
      filters: {
        events: [
          {
            id: 'routine_missed_digest',
            name: 'routine_missed_digest',
            type: 'events',
            properties: [{ key: 'is_internal', type: 'event', value: ['true'], operator: 'is_not' }],
          },
        ],
        source: 'events',
        filter_test_accounts: true,
      },
    },
    // Once per person per day. The digest itself waits a little longer
    // (`MISS_DIGEST_GAP_MS`), so the mask only catches a repeat, never the next day's.
    trigger_masking: { hash: '{person.id}', ttl: 86_400, threshold: null },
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
