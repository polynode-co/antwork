import { emailButtonSecondary, emailSignature, emailSignatureText, emailText } from '../../email-layout'
import { promptSection, promptSectionText } from './blocks'
import {
  LIQUID_FIRST_NAME,
  LIQUID_PLATFORM_NAME,
  UNSUBSCRIBE_LABEL,
  UNSUBSCRIBE_TEXT,
  fillSlots,
  lifecycleHtml,
  liquidMediaBranch,
  liquidMediaWord,
  withUtm,
} from './shell'
import type { LifecycleEmail } from './types'

/**
 * The platform of the draft that triggered the workflow. `post_created`
 * carries it on every event.
 */
const PLATFORM_SLUG = 'event.properties.platform'
const branch = (media: string, text: string) => liquidMediaBranch(PLATFORM_SLUG, media, text)
/** Plain slots, filled after escaping so the Liquid's quotes survive. */
const SLOT = 'PLATFORMNAMESLOT'
const MEDIA_SLOT = 'MEDIAWORDSLOT'
const fill = (rendered: string) =>
  fillSlots(rendered, { [SLOT]: LIQUID_PLATFORM_NAME, [MEDIA_SLOT]: liquidMediaWord(PLATFORM_SLUG) })

const LEAD = 'Your draft has not gone out. Antwork never publishes without you, so tell your AI one of these:'
const PROMPT_LABEL = 'Paste into your AI'
const PROMPTS = [
  'Publish my latest draft now.',
  'Schedule my latest draft for tomorrow at 9am.',
  'Make my latest draft shorter and drop the hashtags.',
]
const POSTS_URL = withUtm('https://antwork.io/home?to=posts', {
  campaign: 'drafted-never-published',
  content: 'open-drafts',
})
const CTA = 'Or open it in Antwork'
/**
 * Instagram, TikTok, YouTube and Pinterest refuse to publish or schedule a
 * draft with no media, and attaching one from the chat breaks in Claude, so
 * "publish my latest draft" was a prompt that could only fail for them.
 * Their way out is the web composer, where uploads work.
 */
const LEAD_MEDIA = `Your ${SLOT} draft has not gone out yet. ${SLOT} needs a ${MEDIA_SLOT} before a post can publish, so if your draft does not have one, add it in Antwork and publish or schedule it from there.`
const MEDIA_URL = withUtm('https://antwork.io/home?to=posts', {
  campaign: 'drafted-never-published',
  content: 'add-media',
})
const CTA_MEDIA = `Add your ${MEDIA_SLOT} and publish`
const NOTE_MEDIA = 'Nothing goes out until you press publish.'
const REPLY = 'Something stopping you? Reply and tell me, I read every one.'
const PREHEADER = 'Your draft is one step away from going out.'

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
  subject: 'Your draft is ready when you are',
  preheader: PREHEADER,
  html: lifecycleHtml(
    PREHEADER,
    [
      emailText(`Hi ${LIQUID_FIRST_NAME},`),
      branch(
        [
          fill(emailText(LEAD_MEDIA)),
          fill(emailButtonSecondary(MEDIA_URL, CTA_MEDIA)),
          emailText(NOTE_MEDIA),
        ].join('\n'),
        [
          emailText(LEAD),
          promptSection(PROMPT_LABEL, PROMPTS),
          emailButtonSecondary(POSTS_URL, CTA),
        ].join('\n')
      ),
      emailText(REPLY, { last: true }),
      emailSignature(),
    ].join('\n'),
    {
      reason: 'You get this because you have a draft in Antwork that has not been published.',
      campaign: 'drafted-never-published',
      unsubscribeLabel: UNSUBSCRIBE_LABEL,
    }
  ),
  text: [
    `Hi ${LIQUID_FIRST_NAME},`,
    '',
    branch(
      [fill(LEAD_MEDIA), '', fill(`${CTA_MEDIA}: ${MEDIA_URL}`), '', NOTE_MEDIA].join('\n'),
      [LEAD, '', promptSectionText(PROMPT_LABEL, PROMPTS), '', `${CTA}: ${POSTS_URL}`].join('\n')
    ),
    '',
    REPLY,
    '',
    emailSignatureText(),
    '',
    UNSUBSCRIBE_TEXT,
  ].join('\n'),
}
