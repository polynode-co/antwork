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
    [MEDIA_SLOT]: liquidMediaWord(PLATFORM_SLUG, { plural: true, locale }),
  })
const branch = (media: string, text: string) => liquidMediaBranch(PLATFORM_SLUG, media, text)

const COPY = {
  en: {
    subject: 'Your first post is live',
    preheader: 'See it live, then line up the next ones in one prompt.',
    heading: 'Your first post is live',
    greeting: liquidGreeting((n) => `Nice one, ${n}.`, 'Nice one.'),
    cta: 'View your post',
    promptLabel: 'Next, paste this into your AI',
    prompts: ['Plan a week of posts about what I am working on, show me the calendar, then schedule them.'],
    promptsMedia: [
      `Draft captions for my next three ${SLOT} posts and save them as drafts. I will add the ${MEDIA_SLOT} in Antwork.`,
    ],
    ctaMedia: `Then add the ${MEDIA_SLOT} in Antwork`,
    reply: 'Anything off about that first one? Reply and tell me, I read every one.',
    reason: 'You get this because you published your first post with Antwork.',
  },
  es: {
    subject: 'Tu primer post ya está publicado',
    preheader: 'Míralo publicado y prepara los siguientes con un solo prompt.',
    heading: 'Tu primer post ya está publicado',
    greeting: liquidGreeting((n) => `Bien hecho, ${n}.`, 'Bien hecho.'),
    cta: 'Ver tu post',
    promptLabel: 'Ahora pega esto en tu IA',
    prompts: ['Planifica una semana de posts sobre lo que estoy haciendo, enséñame el calendario y después prográmalos.'],
    promptsMedia: [
      `Escribe los textos de mis próximos tres posts de ${SLOT} y guárdalos como borradores. Yo añadiré mis ${MEDIA_SLOT} en Antwork.`,
    ],
    ctaMedia: `Después añade tus ${MEDIA_SLOT} en Antwork`,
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
      emailButton(postHref, c.cta),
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
      '',
      `${c.cta}: ${postHref}`,
      '',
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
