import { emailButtonSecondary, emailText } from '../../email-layout'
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

const CAMPAIGN = 'drafted-never-published'
/**
 * The platform of the draft that triggered the workflow. `post_created`
 * carries it on every event.
 */
const PLATFORM_SLUG = 'event.properties.platform'
const branch = (media: string, text: string) => liquidMediaBranch(PLATFORM_SLUG, media, text)
/** Plain slots, filled after escaping so the Liquid's quotes survive. */
const SLOT = 'PLATFORMNAMESLOT'
const MEDIA_SLOT = 'MEDIAWORDSLOT'
const fill = (locale: Locale) => (rendered: string) =>
  fillSlots(rendered, { [SLOT]: LIQUID_PLATFORM_NAME, [MEDIA_SLOT]: liquidMediaWord(PLATFORM_SLUG, { locale }) })

/**
 * Instagram, TikTok, YouTube and Pinterest refuse to publish or schedule a
 * draft with no media, and attaching one from the chat breaks in Claude, so
 * "publish my latest draft" was a prompt that could only fail for them.
 * Their way out is the web composer, where uploads work.
 */
const COPY = {
  en: {
    subject: 'Your draft is ready when you are',
    preheader: 'Your draft is one step away from going out.',
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    lead: 'Your draft has not gone out. Antwork never publishes without you, so tell your AI one of these:',
    promptLabel: 'Paste into your AI',
    prompts: [
      'Publish my latest draft now.',
      'Schedule my latest draft for tomorrow at 9am.',
      'Make my latest draft shorter and drop the hashtags.',
    ],
    cta: 'Or open it in Antwork',
    leadMedia: `Your ${SLOT} draft has not gone out yet. ${SLOT} needs a ${MEDIA_SLOT} before a post can publish, so if your draft does not have one, add it in Antwork and publish or schedule it from there.`,
    ctaMedia: `Add your ${MEDIA_SLOT} and publish`,
    noteMedia: 'Nothing goes out until you press publish.',
    reply: 'Something stopping you? Reply and tell me, I read every one.',
    reason: 'You get this because you have a draft in Antwork that has not been published.',
  },
  es: {
    subject: 'Tu borrador está listo cuando tú lo estés',
    preheader: 'A tu borrador le falta un paso para publicarse.',
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    lead: 'Tu borrador aún no se ha publicado. Antwork nunca publica sin ti, así que dile a tu IA una de estas:',
    promptLabel: 'Pega esto en tu IA',
    prompts: [
      'Publica mi último borrador ahora.',
      'Programa mi último borrador para mañana a las 9:00.',
      'Haz mi último borrador más corto y quita los hashtags.',
    ],
    cta: 'O ábrelo en Antwork',
    leadMedia: `Tu borrador de ${SLOT} aún no se ha publicado. ${SLOT} necesita ${MEDIA_SLOT} para publicar, así que si a tu borrador le falta, añade tu ${MEDIA_SLOT} en Antwork y publica o programa el post desde ahí.`,
    ctaMedia: `Añade tu ${MEDIA_SLOT} y publica`,
    noteMedia: 'No se publica nada hasta que pulses publicar.',
    reply: '¿Algo te frena? Responde y cuéntamelo, leo todos.',
    reason: 'Recibes esto porque tienes un borrador en Antwork que no se ha publicado.',
  },
}

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  const f = fill(locale)
  const postsUrl = homeLink(locale, 'posts', { campaign: CAMPAIGN, content: 'open-drafts' })
  const mediaUrl = homeLink(locale, 'posts', { campaign: CAMPAIGN, content: 'add-media' })
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailText(c.greeting),
      branch(
        [f(emailText(c.leadMedia)), f(emailButtonSecondary(mediaUrl, c.ctaMedia)), emailText(c.noteMedia)].join('\n'),
        [emailText(c.lead), promptSection(c.promptLabel, c.prompts), emailButtonSecondary(postsUrl, c.cta)].join('\n')
      ),
      emailText(c.reply, { last: true }),
    ].join('\n'),
    text: [
      c.greeting,
      '',
      branch(
        [f(c.leadMedia), '', f(`${c.ctaMedia}: ${mediaUrl}`), '', c.noteMedia].join('\n'),
        [c.lead, '', promptSectionText(c.promptLabel, c.prompts), '', `${c.cta}: ${postsUrl}`].join('\n')
      ),
      '',
      c.reply,
    ].join('\n'),
  }
}

/**
 * Sent when someone drafts a post and does not publish or schedule it within
 * two days.
 *
 * Safe by construction: only people who genuinely drafted can enter, so it
 * cannot misfire on inactive users.
 */
export const draftedNeverPublished: LifecycleEmail = {
  key: 'drafted-never-published',
  name: 'Activation — drafted, never published',
  // The workflow step is what sends; the library copy is only what new steps clone from.
  target: {
    kind: 'hog_flow_action',
    id: '019feb8c-221e-0000-08c3-46195dc5bbda',
    actionId: 'email_user',
    libraryTemplateId: '019feb8a-747b-0000-c687-d6d4185c57e0',
  },
  ...bilingualEmail({ en: render('en'), es: render('es') }, { campaign: CAMPAIGN }),
}
