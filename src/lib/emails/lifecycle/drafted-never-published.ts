import { emailButton, emailButtonPair, emailButtonSecondary, emailText } from '../../email-layout'
import type { Locale } from './blocks'
import {
  LIQUID_PLATFORM_NAME,
  bilingualEmail,
  fillSlots,
  homeLink,
  liquidGreeting,
  liquidMediaBranch,
  liquidMediaWord,
  withUtm,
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
 * The draft itself, open in the composer with one panel ready (`?focus=`, the
 * same links the MCP tools hand back as `scheduleUrl` / `publishUrl` /
 * `mediaUrl`). The server `post_created` carries `post_id` and
 * `workspace_id`; a browser one may not, and falls back to the posts list.
 * Opening the link sends nothing: the click in the composer does.
 */
function draftLink(locale: Locale, focus: 'schedule' | 'publish' | 'media'): string {
  const compose = withUtm(
    `https://antwork.io${locale === 'es' ? '/es' : ''}/workspace/{{ event.properties.workspace_id }}/compose?postId={{ event.properties.post_id }}&focus=${focus}`,
    { campaign: CAMPAIGN, content: focus }
  )
  const fallback = homeLink(locale, 'posts', { campaign: CAMPAIGN, content: `${focus}-list` })
  return `{% if event.properties.post_id and event.properties.workspace_id %}${compose}{% else %}${fallback}{% endif %}`
}

/**
 * The buttons are the draft's next step, not the posts list. The old copy
 * sent everyone to `/home?to=posts` with three prompts to paste into their
 * AI, which asked more of the reader than one click.
 *
 * Instagram, TikTok, YouTube and Pinterest refuse to publish or schedule a
 * draft with no media, so their one button opens the media picker on that
 * draft, where uploads work from any client.
 */
const COPY = {
  en: {
    subject: 'Your draft is ready when you are',
    preheader: 'Pick a time or post it now. One click from your draft.',
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    lead: `Your ${SLOT} draft is saved but has not gone out. A draft stays a draft until you send it, so it is waiting on one click:`,
    schedule: 'Schedule it',
    publish: 'Post it now',
    ai: 'Prefer your AI? Tell it “Publish my latest draft”.',
    leadMedia: `Your ${SLOT} draft is saved, but ${SLOT} only publishes with a ${MEDIA_SLOT}. Add one and it is ready to go.`,
    ctaMedia: `Add your ${MEDIA_SLOT}`,
    noteMedia: 'This draft does not go out until you press publish.',
    reply: 'Something stopping you? Reply and tell me, I read every one.',
    reason: 'You get this because you have a draft in Antwork that has not been published.',
  },
  es: {
    subject: 'Tu borrador está listo cuando tú lo estés',
    preheader: 'Elige una hora o publícalo ya. A un clic desde tu borrador.',
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    lead: `Tu borrador de ${SLOT} está guardado pero aún no se ha publicado. Un borrador sigue siendo borrador hasta que lo envías, así que solo falta un clic:`,
    schedule: 'Prográmalo',
    publish: 'Publícalo ya',
    ai: '¿Prefieres tu IA? Dile «Publica mi último borrador».',
    leadMedia: `Tu borrador de ${SLOT} está guardado, pero ${SLOT} solo publica con ${MEDIA_SLOT}. Añádelo y estará listo.`,
    ctaMedia: `Añade tu ${MEDIA_SLOT}`,
    noteMedia: 'Este borrador no se publica hasta que pulses publicar.',
    reply: '¿Algo te frena? Responde y cuéntamelo, leo todos.',
    reason: 'Recibes esto porque tienes un borrador en Antwork que no se ha publicado.',
  },
}

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  const f = fill(locale)
  const scheduleUrl = draftLink(locale, 'schedule')
  const publishUrl = draftLink(locale, 'publish')
  const mediaUrl = draftLink(locale, 'media')
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailText(c.greeting),
      branch(
        [f(emailText(c.leadMedia)), f(emailButton(mediaUrl, c.ctaMedia)), emailText(c.noteMedia)].join('\n'),
        [
          f(emailText(c.lead)),
          emailButtonPair(emailButton(scheduleUrl, c.schedule), emailButtonSecondary(publishUrl, c.publish)),
          emailText(c.ai),
        ].join('\n')
      ),
      emailText(c.reply, { last: true }),
    ].join('\n'),
    text: [
      c.greeting,
      '',
      branch(
        [f(c.leadMedia), '', f(`${c.ctaMedia}: ${mediaUrl}`), '', c.noteMedia].join('\n'),
        [f(c.lead), '', `${c.schedule}: ${scheduleUrl}`, `${c.publish}: ${publishUrl}`, '', c.ai].join('\n')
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
  sender: 'iker',
  ...bilingualEmail({ en: render('en'), es: render('es') }, { campaign: CAMPAIGN }),
}
