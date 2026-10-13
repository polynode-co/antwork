import {
  emailButton,
  emailButtonSecondary,
  emailHeading,
  emailSignature,
  emailSignatureText,
  emailText,
} from '../../email-layout'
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
 * The live post when the publish event carried its URL (`published_url`, since
 * 2026-10-09), otherwise the posts list. Decided per send.
 */
const POSTS_URL = withUtm('https://antwork.io/home?to=posts', {
  campaign: 'first-post-published',
  content: 'view-post',
})
const POST_HREF = `{% if event.properties.published_url %}{{ event.properties.published_url }}{% else %}${POSTS_URL}{% endif %}`
const HEADING = 'Your first post is live'
const CTA = 'View your post'
const PROMPT_LABEL = 'Next, paste this into your AI'
const PROMPTS = ['Plan a week of posts about what I am working on, show me the calendar, then schedule them.']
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
const fill = (rendered: string) =>
  fillSlots(rendered, {
    [SLOT]: LIQUID_PLATFORM_NAME,
    [MEDIA_SLOT]: liquidMediaWord(PLATFORM_SLUG, { plural: true }),
  })
const branch = (media: string, text: string) => liquidMediaBranch(PLATFORM_SLUG, media, text)
const PROMPTS_MEDIA = [
  `Draft captions for my next three ${SLOT} posts and save them as drafts. I will add the ${MEDIA_SLOT} in Antwork.`,
]
const DRAFTS_URL = withUtm('https://antwork.io/home?to=posts', {
  campaign: 'first-post-published',
  content: 'add-media',
})
const CTA_MEDIA = `Then add the ${MEDIA_SLOT} in Antwork`
const REPLY = 'Anything off about that first one? Reply and tell me, I read every one.'
const PREHEADER = 'See it live, then line up the next ones in one prompt.'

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
  subject: 'Your first post is live',
  preheader: PREHEADER,
  html: lifecycleHtml(
    PREHEADER,
    [
      emailHeading(HEADING),
      emailText(`Nice one, ${LIQUID_FIRST_NAME}.`),
      emailButton(POST_HREF, CTA),
      branch(
        [fill(promptSection(PROMPT_LABEL, PROMPTS_MEDIA)), fill(emailButtonSecondary(DRAFTS_URL, CTA_MEDIA))].join('\n'),
        promptSection(PROMPT_LABEL, PROMPTS)
      ),
      emailText(REPLY, { last: true }),
      emailSignature(),
    ].join('\n'),
    {
      reason: 'You get this because you published your first post with Antwork.',
      campaign: 'first-post-published',
      unsubscribeLabel: UNSUBSCRIBE_LABEL,
    }
  ),
  text: [
    HEADING,
    '',
    `Nice one, ${LIQUID_FIRST_NAME}.`,
    '',
    `${CTA}: ${POST_HREF}`,
    '',
    branch(
      [fill(promptSectionText(PROMPT_LABEL, PROMPTS_MEDIA)), '', fill(`${CTA_MEDIA}: ${DRAFTS_URL}`)].join('\n'),
      promptSectionText(PROMPT_LABEL, PROMPTS)
    ),
    '',
    REPLY,
    '',
    emailSignatureText(),
    '',
    UNSUBSCRIBE_TEXT,
  ].join('\n'),
}
