import { emailText, escapeHtml } from '../../email-layout'
import { surfaceColors } from '../../colors'
import { promptSection, promptSectionText, type Locale } from './blocks'
import {
  bilingualEmail,
  fillSlots,
  homeLink,
  liquidGreeting,
  liquidMediaBranch,
  liquidMediaWord,
  liquidPlatformName,
  type LocalizedEmail,
} from './shell'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'explored-no-draft'

/**
 * The design's secondary action (antwork.pen, "Email v2 · A"): a flame text
 * link with an arrow, under the prompts, rather than an outlined button that
 * competed with them.
 */
const textLink = (href: string, label: string) =>
  emailText(`<a href="${escapeHtml(href)}" style="color:${surfaceColors.flame};font-weight:600;text-decoration:none;">${label} &rarr;</a>`)
const PLATFORM_SLUG = 'person.properties.last_connected_platform'
const SLOT = 'PLATFORMNAMESLOT'
const MEDIA_SLOT = 'MEDIAWORDSLOT'
/** The fallback goes through the replace chain, so it must contain no slug (`x` included). */
const PLATFORM_FALLBACK: Record<Locale, string> = { en: 'social', es: 'redes sociales' }
const fill = (locale: Locale) => (rendered: string) =>
  fillSlots(rendered, {
    [SLOT]: liquidPlatformName(PLATFORM_SLUG, PLATFORM_FALLBACK[locale]),
    [MEDIA_SLOT]: liquidMediaWord(PLATFORM_SLUG, { locale }),
  })
const branch = (media: string, text: string) => liquidMediaBranch(PLATFORM_SLUG, media, text)

/**
 * Instagram and Threads post insights need insights scopes that not every
 * account has granted Antwork, so stats for those accounts can come back
 * empty. Said only to people whose last connected
 * platform is one of the two, and as a fact, not a promise of a date.
 */
const IS_META = `${PLATFORM_SLUG} == 'instagram' or ${PLATFORM_SLUG} == 'threads'`

const COPY = {
  en: {
    subject: 'Your AI can draft your next post too',
    preheader: 'You have looked around. Try one draft, in your own voice.',
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    meta: `About your ${SLOT} stats: Antwork cannot read them for every account yet, so the numbers can show as empty for now.`,
    lead: `Your AI has had a look at your ${SLOT} account. Next, ask it for a draft: it reads your recent posts and writes in your voice. Paste this:`,
    leadMedia: `Your AI has had a look at your ${SLOT} account. Next, ask it for a caption: it reads your recent posts and writes in your voice, and you add the ${MEDIA_SLOT} in Antwork. Paste this:`,
    promptLabel: 'Paste into your AI',
    prompts: [
      `Draft my next ${SLOT} post in my voice, about what I am working on this week. Show it to me before anything goes out.`,
    ],
    promptsMedia: [
      `Write the caption for my next ${SLOT} post in my voice, about what I am working on this week, and save it as a draft. I will add the ${MEDIA_SLOT} in Antwork.`,
    ],
    note: 'Nothing is published until you say so.',
    cta: 'Or write it in Antwork',
    ctaMedia: `Then add your ${MEDIA_SLOT} in Antwork`,
    reply: 'Stuck on something? Reply and tell me, I read every one.',
    reason: 'You get this because you connected a social account to Antwork and have not drafted yet.',
  },
  es: {
    subject: 'Tu IA también puede escribir tu próximo post',
    preheader: 'Ya has echado un vistazo. Prueba con un borrador con tu propia voz.',
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    meta: `Sobre tus estadísticas de ${SLOT}: Antwork aún no puede leerlas en todas las cuentas, así que por ahora los números pueden aparecer vacíos.`,
    lead: `Tu IA ya ha echado un vistazo a tu cuenta de ${SLOT}. Ahora pídele un borrador: lee tus posts recientes y escribe con tu voz. Pega esto:`,
    leadMedia: `Tu IA ya ha echado un vistazo a tu cuenta de ${SLOT}. Ahora pídele el texto de un post: lee tus posts recientes y escribe con tu voz, y tú añades tu ${MEDIA_SLOT} en Antwork. Pega esto:`,
    promptLabel: 'Pega esto en tu IA',
    prompts: [
      `Escribe un borrador de mi próximo post de ${SLOT} con mi voz, sobre lo que estoy haciendo esta semana. Enséñamelo antes de publicar nada.`,
    ],
    promptsMedia: [
      `Escribe el texto de mi próximo post de ${SLOT} con mi voz, sobre lo que estoy haciendo esta semana, y guárdalo como borrador. Yo añadiré mi ${MEDIA_SLOT} en Antwork.`,
    ],
    note: 'No se publica nada hasta que tú lo digas.',
    cta: 'O escríbelo en Antwork',
    ctaMedia: `Después añade tu ${MEDIA_SLOT} en Antwork`,
    reply: '¿Te has atascado en algo? Responde y cuéntamelo, leo todos.',
    reason: 'Recibes esto porque conectaste una red social a Antwork y aún no has escrito ningún borrador.',
  },
}

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  const f = fill(locale)
  const composeUrl = homeLink(locale, 'compose', { campaign: CAMPAIGN, content: 'open-compose' })
  /** A caption the AI saved is on the posts page; the photo or video goes on there. */
  const postsUrl = homeLink(locale, 'posts', { campaign: CAMPAIGN, content: 'add-media' })
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailText(c.greeting),
      `{% if ${IS_META} %}${f(emailText(c.meta))}{% endif %}`,
      branch(f(emailText(c.leadMedia)), f(emailText(c.lead))),
      branch(f(promptSection(c.promptLabel, c.promptsMedia)), f(promptSection(c.promptLabel, c.prompts))),
      emailText(c.note),
      branch(f(textLink(postsUrl, c.ctaMedia)), textLink(composeUrl, c.cta)),
      emailText(c.reply, { last: true }),
    ].join('\n'),
    text: [
      c.greeting,
      '',
      `{% if ${IS_META} %}${f(c.meta)}\n\n{% endif %}${branch(f(c.leadMedia), f(c.lead))}`,
      '',
      branch(f(promptSectionText(c.promptLabel, c.promptsMedia)), f(promptSectionText(c.promptLabel, c.prompts))),
      '',
      c.note,
      '',
      branch(f(`${c.ctaMedia}: ${postsUrl}`), `${c.cta}: ${composeUrl}`),
      '',
      c.reply,
    ].join('\n'),
  }
}

/**
 * For people who connected a social account and used their AI only to look:
 * list_social_accounts, fetch_platform_posts, get_performance, and no draft.
 * On Instagram the stats they asked for came back empty.
 *
 * Distinct from `connected-ai-no-draft`, which fires on `ai_client_connected`
 * whether or not the AI was ever used; this one is for someone who did use
 * it, so it can say so and name the one step they skipped.
 */
export const exploredNoDraft: LifecycleEmail = {
  key: 'explored-no-draft',
  name: 'Activation — explored, never drafted',
  // Draft workflow "Explored, never drafted"; this deploy's sync writes the copy, then it is enabled.
  target: { kind: 'hog_flow_action', id: '01a134a0-0109-0000-f70e-303f1811c506', actionId: 'email_user' },
  sender: 'iker',
  ...bilingualEmail({ en: render('en'), es: render('es') }, { campaign: CAMPAIGN }),
}
