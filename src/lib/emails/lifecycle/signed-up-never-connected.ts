import { emailSignature, emailSignatureText, emailText } from '../../email-layout'
import { PLATFORM_ROWS, linkSection, linkSectionText } from './blocks'
import { LIQUID_FIRST_NAME, lifecycleHtml } from './shell'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'signed-up-never-connected'
const LEAD = 'Your Antwork account has nothing to post to yet. Pick one, it opens that platform’s sign-in:'
const LABEL = 'Connect a social account'
const REPLY = 'Stuck on something? Reply and tell me, I read every one.'
const PREHEADER = 'One click on a platform below and your AI can post to it.'

/**
 * Sent when someone creates an account and connects nothing within 24 hours.
 *
 * The top of the activation funnel, and the only one of the four that can reach
 * this group: the other three all trigger on an action that already happened.
 * The workflow exits on any sign of life, so it only lands on people who
 * genuinely did nothing.
 */
export const signedUpNeverConnected: LifecycleEmail = {
  key: 'signed-up-never-connected',
  name: 'Activation — signed up, never connected',
  target: { kind: 'messaging_template', id: '01a03464-2128-0000-3000-cd12fe31202d' },
  subject: 'Connect one account to start posting',
  preheader: PREHEADER,
  html: lifecycleHtml(
    PREHEADER,
    [
      emailText(`Hi ${LIQUID_FIRST_NAME},`),
      emailText(LEAD),
      linkSection(LABEL, PLATFORM_ROWS, 'en', CAMPAIGN),
      emailText(REPLY, { last: true }),
      emailSignature(),
    ].join('\n'),
    { reason: 'You get this because you signed up for Antwork and have not connected an account.' }
  ),
  text: [
    `Hi ${LIQUID_FIRST_NAME},`,
    '',
    LEAD,
    '',
    linkSectionText(LABEL, PLATFORM_ROWS, 'en', CAMPAIGN),
    '',
    REPLY,
    '',
    emailSignatureText(),
  ].join('\n'),
}
