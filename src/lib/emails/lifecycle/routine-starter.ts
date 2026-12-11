import { emailText } from '../../email-layout'
import enMessages from '@/messages/en.json'
import esMessages from '@/messages/es.json'
import type { Locale } from './blocks'
import { emailActions, emailActionsText, emailTag, noticePanel, panelText } from './notice-blocks'
import { bilingualEmail, fillSlots, liquidGreeting, liquidPlatformName, withUtm, type LocalizedEmail } from './shell'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'autopilot-starter'

/** Set on every new connection (`src/lib/social-connect-analytics.ts`). */
const PLATFORM_SLUG = 'person.properties.last_connected_platform'
const SLOT = 'PLATFORMNAMESLOT'
/** The fallback goes through the replace chain, so it must contain no slug (`x` included). */
const PLATFORM_FALLBACK: Record<Locale, string> = { en: 'social', es: 'redes sociales' }

/**
 * The ready-made routine shown, by the network the reader connected last. The
 * keys are the Autopilot page's own suggestions (`routine-suggestions.ts`), and
 * the name, schedule line and brief are read from its translations, so the
 * email shows exactly what the form opens with.
 */
type StarterKey = 'linkedinRhythm' | 'xWeekdays' | 'weeklyRecap'
const BRANCHES: Array<[condition: string | null, key: StarterKey]> = [
  [`${PLATFORM_SLUG} == 'linkedin'`, 'linkedinRhythm'],
  [`${PLATFORM_SLUG} == 'x' or ${PLATFORM_SLUG} == 'twitter'`, 'xWeekdays'],
  [null, 'weeklyRecap'],
]

const PRESETS = {
  en: enMessages.routines.suggestions.presets,
  es: esMessages.routines.suggestions.presets,
}

const COPY = {
  en: {
    subject: 'Let your AI draft your posts on a schedule',
    preheader: 'One routine, ready to go. Every run saves drafts for you to approve.',
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    lead: `Autopilot runs a routine in your AI on a schedule: it reads your recent ${SLOT} posts and writes new drafts in your voice. Here is one that is ready to go:`,
    tag: 'drafts only',
    note: 'Every run of this routine saves drafts, and a draft goes out only when you publish or schedule it. You can pause the routine or change it any time, including to one that schedules or publishes on its own.',
    cta: 'Set up this routine',
    other: 'See other routines',
    reply: 'Want it to write about something else? Reply and tell me, I read every one.',
    reason: 'You get this because you connected a social account to Antwork and have not set up a routine yet.',
  },
  es: {
    subject: 'Deja que tu IA escriba tus borradores con un horario',
    preheader: 'Una rutina lista para usar. Cada ejecución guarda borradores para que los apruebes.',
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    lead: `El piloto automático ejecuta una rutina en tu IA con un horario: lee tus publicaciones recientes de ${SLOT} y escribe borradores nuevos con tu voz. Aquí tienes una lista para usar:`,
    tag: 'solo borradores',
    note: 'Cada ejecución de esta rutina guarda borradores, y un borrador solo sale cuando lo publicas o lo programas. Puedes pausar la rutina o cambiarla cuando quieras, también a una que programe o publique por su cuenta.',
    cta: 'Configurar esta rutina',
    other: 'Ver otras rutinas',
    reply: '¿Quieres que escriba sobre otra cosa? Responde y cuéntamelo, leo todos.',
    reason: 'Recibes esto porque conectaste una red social a Antwork y aún no has configurado ninguna rutina.',
  },
}

/** `/home?to=routines` resolves the reader's workspace; `suggestion` opens the New routine form filled in. */
function routinesLink(locale: Locale, key: StarterKey | null): string {
  const query = key ? `?to=routines&suggestion=${key}` : '?to=routines'
  return withUtm(`https://antwork.io${locale === 'es' ? '/es' : ''}/home${query}`, {
    campaign: CAMPAIGN,
    content: key ? `setup-${key}` : 'all-routines',
  })
}

/** `{% if a %}…{% elsif b %}…{% else %}…{% endif %}` over the branches. */
function byPlatform(render: (key: StarterKey) => string): string {
  return (
    BRANCHES.map(([condition, key], i) => {
      const body = render(key)
      if (condition === null) return `{% else %}${body}`
      return `{% ${i === 0 ? 'if' : 'elsif'} ${condition} %}${body}`
    }).join('') + '{% endif %}'
  )
}

const plain = (html: string) => html.replace(/<[^>]+>/g, '')

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  const fill = (s: string) => fillSlots(s, { [SLOT]: liquidPlatformName(PLATFORM_SLUG, PLATFORM_FALLBACK[locale]) })
  const preset = (key: StarterKey) => PRESETS[locale][key]
  const button = (key: StarterKey) => ({ href: routinesLink(locale, key), label: c.cta })
  const other = { href: routinesLink(locale, null), label: c.other }

  const panel = (key: StarterKey) =>
    noticePanel({
      head: preset(key).name,
      tag: emailTag(c.tag, 'flame'),
      body: [panelText(`<strong>${preset(key).why}</strong>`), panelText(`“${preset(key).brief}”`, { last: true })].join(''),
    })

  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      fill(emailText(`${c.greeting} ${c.lead}`)),
      byPlatform(panel),
      emailText(c.note),
      byPlatform((key) => emailActions(button(key), other)),
      emailText(c.reply, { last: true }),
    ].join('\n'),
    text: [
      fill(plain(`${c.greeting} ${c.lead}`)),
      '',
      byPlatform((key) => `${preset(key).name}\n${preset(key).why}\n“${preset(key).brief}”`),
      '',
      c.note,
      '',
      byPlatform((key) => emailActionsText(button(key), other)),
      '',
      c.reply,
    ].join('\n'),
  }
}

/**
 * Day 3 after a first connection, for people who have not set up an Autopilot
 * routine: one ready-made routine for the network they connected, and a
 * button that opens the New routine form filled in with it (drafts only, as
 * every suggestion is) (#2821).
 *
 * The workflow filters out Instagram, TikTok, YouTube and Pinterest as the
 * last connected platform: a run skips a network that needs a file, so the
 * suggestions only use text-friendly accounts.
 *
 * Built switched off; it sends nothing until Iker approves the copy and
 * enables the workflow in PostHog.
 */
export const routineStarter: LifecycleEmail = {
  key: 'routine-starter',
  name: 'Autopilot — day 3, a ready-made routine',
  // Draft workflow created 2026-11-12, switched off; the prd deploy's sync writes this copy into its step.
  target: { kind: 'hog_flow_action', id: '01a1cfcd-76d0-0000-fb65-ba54936a0f96', actionId: 'email_routine_starter' },
  sender: 'iker',
  ...bilingualEmail({ en: render('en'), es: render('es') }, { campaign: CAMPAIGN }),
}
