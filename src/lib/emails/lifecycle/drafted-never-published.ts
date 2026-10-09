import { emailButtonSecondary, emailSignature, emailSignatureText, emailText } from '../../email-layout'
import { promptSection, promptSectionText } from './blocks'
import { LIQUID_FIRST_NAME, lifecycleHtml, withUtm } from './shell'
import type { LifecycleEmail } from './types'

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
const REPLY = 'Something stopping you? Reply and tell me, I read every one.'
const PREHEADER = 'Publish, schedule or fix it in one sentence to your AI.'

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
      emailText(LEAD),
      promptSection(PROMPT_LABEL, PROMPTS),
      emailButtonSecondary(POSTS_URL, CTA),
      emailText(REPLY, { last: true }),
      emailSignature(),
    ].join('\n'),
    { reason: 'You get this because you have a draft in Antwork that has not been published.', campaign: 'drafted-never-published' }
  ),
  text: [
    `Hi ${LIQUID_FIRST_NAME},`,
    '',
    LEAD,
    '',
    promptSectionText(PROMPT_LABEL, PROMPTS),
    '',
    `${CTA}: ${POSTS_URL}`,
    '',
    REPLY,
    '',
    emailSignatureText(),
  ].join('\n'),
}
