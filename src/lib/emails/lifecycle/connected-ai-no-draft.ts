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

const CAMPAIGN = 'connected-ai-no-draft'

/**
 * The design's secondary action (antwork.pen, "Email v2 · A"): a flame text
 * link with an arrow, under the prompts, rather than an outlined button that
 * competed with them.
 */
const textLink = (href: string, label: string) =>
  emailText(`<a href="${escapeHtml(href)}" style="color:${surfaceColors.flame};font-weight:600;text-decoration:none;">${label} &rarr;</a>`)
/**
 * The platform they last connected, or "social" for someone with no
 * `last_connected_platform` yet ("my next social post" still reads). It used to say LinkedIn
 * to everyone, whatever they connected.
 *
 * `promptSection` escapes its prompts, which would turn the Liquid's quotes
 * into entities, so the prompts carry a plain slot and the Liquid goes in after.
 */
const SLOT = 'PLATFORMNAMESLOT'
const PLATFORM_SLUG = 'person.properties.last_connected_platform'
const MEDIA_SLOT = 'MEDIAWORDSLOT'
/** The fallback goes through the replace chain, so it must contain no slug (`x` included). */
const PLATFORM_FALLBACK: Record<Locale, string> = { en: 'social', es: 'redes sociales' }
const fill = (locale: Locale) => (rendered: string) =>
  fillSlots(rendered, {
    [SLOT]: liquidPlatformName(PLATFORM_SLUG, PLATFORM_FALLBACK[locale]),
    [MEDIA_SLOT]: liquidMediaWord(PLATFORM_SLUG, { locale }),
  })
/**
 * For Instagram, TikTok, YouTube and Pinterest "draft my next post" gets a
 * caption back and then a request for an image, and attaching an image from
 * the chat is the step that breaks in Claude. So that branch asks the AI for
 * the caption only and sends the image through the web composer, where
 * uploads work.
 *
 * Decided per send on the platform they connected last, like the platform name.
 */
const branch = (media: string, text: string) => liquidMediaBranch(PLATFORM_SLUG, media, text)

/**
 * Every prompt ends in a draft. A first prompt that only looks around
 * (list_social_accounts, fetch_platform_posts, get_performance) never reaches
 * get_post_context: the old one ("which of my last 10 posts performed best")
 * went that way, and for Instagram it could come back empty when the account
 * has not granted the insights scopes. Each works on a fresh workspace with
 * one account and no history in Antwork.
 *
 * The media prompts are caption-only on purpose: create_post saves them and
 * flags `mediaRequired`.
 */
const COPY = {
  en: {
    subject: 'Your first post is one sentence away',
    preheader: 'One sentence to your AI gets you a first draft in your own voice.',
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    lead: "Your account is connected to {{ person.properties.mcp_client_name | default: 'your AI' }}. The fastest way to see what Antwork does is to ask it for a draft. Paste one of these:",
    leadMedia: `Your account is connected to {{ person.properties.mcp_client_name | default: 'your AI' }}. ${SLOT} posts need a ${MEDIA_SLOT}, so start with the words: your AI writes the caption, you add the ${MEDIA_SLOT} in Antwork. Paste one of these:`,
    promptLabel: 'Paste into your AI',
    prompts: [
      `Draft my next ${SLOT} post in my voice, about what I am working on this week. Show it to me before anything goes out.`,
      `Read my recent ${SLOT} posts, suggest three ideas for the next one, then draft the best one.`,
      `Plan my ${SLOT} posts for next week and show me the drafts before scheduling anything.`,
    ],
    promptsMedia: [
      `Write the caption for my next ${SLOT} post in my voice, about what I am working on this week, and save it as a draft. I will add the ${MEDIA_SLOT} in Antwork.`,
      `Read my recent ${SLOT} posts, suggest three ideas for the next one, then save the best one as a draft caption. I will add the ${MEDIA_SLOT} in Antwork.`,
    ],
    note: 'Nothing is published until you say so.',
    cta: 'Or write it in Antwork',
    ctaMedia: `Then add your ${MEDIA_SLOT} in Antwork`,
    reply: 'Stuck on something? Reply and tell me, I read every one.',
    reason: 'You get this because you connected an AI to Antwork and have not drafted yet.',
  },
  es: {
    subject: 'Tu primer post está a una frase',
    preheader: 'Una frase a tu IA y tendrás un primer borrador con tu propia voz.',
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    lead: "Tu cuenta está conectada a {{ person.properties.mcp_client_name | default: 'tu IA' }}. La forma más rápida de ver lo que hace Antwork es pedirle un borrador. Pega uno de estos:",
    leadMedia: `Tu cuenta está conectada a {{ person.properties.mcp_client_name | default: 'tu IA' }}. Los posts de ${SLOT} necesitan ${MEDIA_SLOT}, así que empieza por el texto: tu IA lo escribe y tú añades tu ${MEDIA_SLOT} en Antwork. Pega uno de estos:`,
    promptLabel: 'Pega esto en tu IA',
    prompts: [
      `Escribe un borrador de mi próximo post de ${SLOT} con mi voz, sobre lo que estoy haciendo esta semana. Enséñamelo antes de publicar nada.`,
      `Lee mis posts recientes de ${SLOT}, propón tres ideas para el siguiente y escribe el borrador de la mejor.`,
      `Planifica mis posts de ${SLOT} para la próxima semana y enséñame los borradores antes de programar nada.`,
    ],
    promptsMedia: [
      `Escribe el texto de mi próximo post de ${SLOT} con mi voz, sobre lo que estoy haciendo esta semana, y guárdalo como borrador. Yo añadiré mi ${MEDIA_SLOT} en Antwork.`,
      `Lee mis posts recientes de ${SLOT}, propón tres ideas para el siguiente y guarda el texto de la mejor como borrador. Yo añadiré mi ${MEDIA_SLOT} en Antwork.`,
    ],
    note: 'No se publica nada hasta que tú lo digas.',
    cta: 'O escríbelo en Antwork',
    ctaMedia: `Después añade tu ${MEDIA_SLOT} en Antwork`,
    reply: '¿Te has atascado en algo? Responde y cuéntamelo, leo todos.',
    reason: 'Recibes esto porque conectaste una IA a Antwork y aún no has escrito ningún borrador.',
  },
}

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  const f = fill(locale)
  const composeUrl = homeLink(locale, 'compose', { campaign: CAMPAIGN, content: 'open-compose' })
  /** The draft the AI saved is on the posts page; that is where the picture goes on. */
  const postsUrl = homeLink(locale, 'posts', { campaign: CAMPAIGN, content: 'add-media' })
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailText(c.greeting),
      branch(f(emailText(c.leadMedia)), emailText(c.lead)),
      branch(f(promptSection(c.promptLabel, c.promptsMedia)), f(promptSection(c.promptLabel, c.prompts))),
      emailText(c.note),
      branch(f(textLink(postsUrl, c.ctaMedia)), textLink(composeUrl, c.cta)),
      emailText(c.reply, { last: true }),
    ].join('\n'),
    text: [
      c.greeting,
      '',
      branch(f(c.leadMedia), c.lead),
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
 * Sent when someone connects an AI client and has not drafted within three days.
 *
 * Triggered on `ai_client_connected`, deliberately not on `mcp_session_started`:
 * that fires on the JSON-RPC initialize handshake with a 30-minute dedupe, so it
 * measures the client process starting rather than any intent.
 */
export const connectedAiNoDraft: LifecycleEmail = {
  key: 'connected-ai-no-draft',
  name: 'Activation — connected AI, no draft yet',
  // The workflow step is what sends; the library copy is only what new steps clone from.
  target: {
    kind: 'hog_flow_action',
    id: '019feb7f-5751-0000-0407-e74ea5c187e0',
    actionId: 'alert_iker',
    libraryTemplateId: '019feb8a-2566-0000-23ae-4769a88b9a2e',
  },
  sender: 'iker',
  ...bilingualEmail({ en: render('en'), es: render('es') }, { campaign: CAMPAIGN }),
}
