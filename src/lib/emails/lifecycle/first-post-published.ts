import { emailEyebrow, emailHeading, emailHero, emailText } from '../../email-layout'
import { promptSection, promptSectionText, type Locale } from './blocks'
import { emailActions, emailActionsText, noticePanel } from './notice-blocks'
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
    eyebrow: `First post · ${SLOT}`,
    subject: 'Your first post is live',
    preheader: 'See it, and what to ask your AI once the first numbers are in.',
    heading: 'Your first post is live',
    greeting: liquidGreeting((n) => `Nice one, ${n}.`, 'Nice one.'),
    live: `It went out on ${SLOT}. Antwork reads its first likes and views within a few hours.`,
    panelHead: `${SLOT} · published`,
    cta: 'View your post',
    postsLink: 'Open your posts',
    promptLabel: 'Then ask your AI, in the chat where you use Antwork',
    prompts: ['How did my last post do, and what should I post next?'],
    promptsMedia: [`Write the caption for my next ${SLOT} post and save it as a draft.`],
    ctaMedia: `And add your ${MEDIA_SLOT} to that draft in Antwork`,
    human: 'Anything off about that first one? Reply and tell me. It goes to Iker, who reads every one.',
    reason: 'You get this because you published your first post with Antwork.',
  },
  es: {
    eyebrow: `Primer post · ${SLOT}`,
    subject: 'Tu primer post ya está publicado',
    preheader: 'Míralo y descubre qué preguntarle a tu IA cuando lleguen los primeros datos.',
    heading: 'Tu primer post ya está publicado',
    greeting: liquidGreeting((n) => `Bien hecho, ${n}.`, 'Bien hecho.'),
    live: `Se ha publicado en ${SLOT}. Antwork leerá sus primeros likes y visualizaciones en unas horas.`,
    panelHead: `${SLOT} · publicado`,
    cta: 'Ver tu post',
    postsLink: 'Abrir tus posts',
    promptLabel: 'Después pregúntale a tu IA, en el chat donde usas Antwork',
    prompts: ['¿Qué tal ha ido mi último post y qué debería publicar ahora?'],
    promptsMedia: [`Escribe el texto de mi próximo post de ${SLOT} y guárdalo como borrador.`],
    ctaMedia: `Y añade tu ${MEDIA_SLOT} a ese borrador en Antwork`,
    human: '¿Algo no te convence de ese primero? Responde y cuéntamelo. Le llega a Iker, que los lee todos.',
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
  const listUrl = homeLink(locale, 'posts', { campaign: CAMPAIGN, content: 'open-posts' })
  const button = { href: postHref, label: c.cta }
  // Media-first platforms: the second action is adding the picture to the draft the prompt makes.
  const mediaLink = { href: draftsUrl, label: c.ctaMedia }
  const postsLink = { href: listUrl, label: c.postsLink }
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      f(emailEyebrow(c.eyebrow)),
      emailHeading(c.heading),
      f(emailText(`${c.greeting} ${c.live}`)),
      f(
        noticePanel({
          head: c.panelHead,
          body: branch(promptSection(c.promptLabel, c.promptsMedia), promptSection(c.promptLabel, c.prompts)),
        })
      ),
      f(branch(emailActions(button, mediaLink), emailActions(button, postsLink))),
    ].join('\n'),
    text: [
      c.heading,
      '',
      f(`${c.greeting} ${c.live}`),
      '',
      f(branch(promptSectionText(c.promptLabel, c.promptsMedia), promptSectionText(c.promptLabel, c.prompts))),
      '',
      f(branch(emailActionsText(button, mediaLink), emailActionsText(button, postsLink))),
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
  sender: 'antwork',
  ...bilingualEmail(
    { en: render('en'), es: render('es') },
    {
      campaign: CAMPAIGN,
      kind: 'system',
      hero: emailHero('first-post-live', 'Your first post is live'),
      human: { en: COPY.en.human, es: COPY.es.human },
    }
  ),
}
