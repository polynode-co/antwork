import { emailButton, emailButtonSecondary, emailHeading, emailText } from '../../email-layout'
import { promptSection, promptSectionText, type Locale } from './blocks'
import {
  LIQUID_PLATFORM_NAME,
  bilingualEmail,
  fillSlots,
  homeLink,
  liquidGreeting,
  liquidMediaBranch,
  liquidMediaWord,
  type LocalizedEmail,
} from './shell'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'first-post-published'
/**
 * "Then schedule them" dead-ends on Instagram, TikTok, YouTube and Pinterest:
 * scheduling refuses a draft with no media, and attaching it from the chat
 * breaks in Claude. So for those the AI writes captions into drafts and the
 * pictures go on in the web composer, where uploads work. Branches on the
 * platform of the post that just published (`post_published` always carries
 * `platform`).
 */
const PLATFORM_SLUG = 'event.properties.platform'
const SLOT = 'PLATFORMNAMESLOT'
const MEDIA_SLOT = 'MEDIAWORDSLOT'
const fill = (locale: Locale) => (rendered: string) =>
  fillSlots(rendered, {
    [SLOT]: LIQUID_PLATFORM_NAME,
    [MEDIA_SLOT]: liquidMediaWord(PLATFORM_SLUG, { locale }),
  })
const branch = (media: string, text: string) => liquidMediaBranch(PLATFORM_SLUG, media, text)

/**
 * Rewritten 2026-11-11 (#2713): a user replied to the old one asking what it
 * meant, and it was not clicked. It said "paste this into your AI"
 * without saying where, and asked for three posts at once. Now: where it went,
 * when its numbers arrive, and one question to ask in the chat they already use.
 */
const COPY = {
  en: {
    subject: 'Your first post is live',
    preheader: 'See it, and what to ask your AI once the first numbers are in.',
    heading: 'Your first post is live',
    greeting: liquidGreeting((n) => `Nice one, ${n}.`, 'Nice one.'),
    live: `It went out on ${SLOT}. Antwork reads its first likes and views within a few hours.`,
    cta: 'View your post',
    where: 'Then, in the chat where you use Antwork (Claude, ChatGPT or another AI):',
    promptLabel: 'Ask your AI',
    prompts: ['How did my last post do, and what should I post next?'],
    promptsMedia: [`Write the caption for my next ${SLOT} post and save it as a draft.`],
    ctaMedia: `And add your ${MEDIA_SLOT} to that draft in Antwork`,
    reply: 'Anything off about that first one? Reply and tell me, I read every one.',
    reason: 'You get this because you published your first post with Antwork.',
  },
  es: {
    subject: 'Tu primer post ya está publicado',
    preheader: 'Míralo y descubre qué preguntarle a tu IA cuando lleguen los primeros datos.',
    heading: 'Tu primer post ya está publicado',
    greeting: liquidGreeting((n) => `Bien hecho, ${n}.`, 'Bien hecho.'),
    live: `Se ha publicado en ${SLOT}. Antwork leerá sus primeros likes y visualizaciones en unas horas.`,
    cta: 'Ver tu post',
    where: 'Después, en el chat donde usas Antwork (Claude, ChatGPT u otra IA):',
    promptLabel: 'Pregúntale a tu IA',
    prompts: ['¿Qué tal ha ido mi último post y qué debería publicar ahora?'],
    promptsMedia: [`Escribe el texto de mi próximo post de ${SLOT} y guárdalo como borrador.`],
    ctaMedia: `Y añade tu ${MEDIA_SLOT} a ese borrador en Antwork`,
    reply: '¿Algo no te convence de ese primero? Responde y cuéntamelo, leo todos.',
    reason: 'Recibes esto porque publicaste tu primer post con Antwork.',
  },
}

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  const f = fill(locale)
  /**
   * The live post when the publish event carried its URL (`published_url`,
   * since 2026-10-09), otherwise the posts list. Decided per send.
   */
  const postsUrl = homeLink(locale, 'posts', { campaign: CAMPAIGN, content: 'view-post' })
  const postHref = `{% if event.properties.published_url %}{{ event.properties.published_url }}{% else %}${postsUrl}{% endif %}`
  const draftsUrl = homeLink(locale, 'posts', { campaign: CAMPAIGN, content: 'add-media' })
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailHeading(c.heading),
      emailText(c.greeting),
      f(emailText(c.live)),
      emailButton(postHref, c.cta),
      emailText(c.where),
      branch(
        [f(promptSection(c.promptLabel, c.promptsMedia)), f(emailButtonSecondary(draftsUrl, c.ctaMedia))].join('\n'),
        promptSection(c.promptLabel, c.prompts)
      ),
      emailText(c.reply, { last: true }),
    ].join('\n'),
    text: [
      c.heading,
      '',
      c.greeting,
      f(c.live),
      '',
      `${c.cta}: ${postHref}`,
      '',
      c.where,
      branch(
        [f(promptSectionText(c.promptLabel, c.promptsMedia)), '', f(`${c.ctaMedia}: ${draftsUrl}`)].join('\n'),
        promptSectionText(c.promptLabel, c.prompts)
      ),
      '',
      c.reply,
    ].join('\n'),
  }
}

/**
 * Sent once, the first time someone publishes through Antwork.
 *
 * No wait node in the workflow: the moment is the message. Masked per person
 * with a three-year TTL so it can only ever send once.
 */
export const firstPostPublished: LifecycleEmail = {
  key: 'first-post-published',
  name: 'Milestone — first post published',
  // The workflow step is what sends; the library copy is only what new steps clone from.
  target: {
    kind: 'hog_flow_action',
    id: '019feb8c-5b88-0000-0b24-2aecad1fdfd3',
    actionId: 'email_user',
    libraryTemplateId: '019feb8a-a0c4-0000-fada-037ffa2c30e6',
  },
  ...bilingualEmail({ en: render('en'), es: render('es') }, { campaign: CAMPAIGN }),
}
