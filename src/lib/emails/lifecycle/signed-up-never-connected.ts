import { emailSignature, emailSignatureText, emailText } from '../../email-layout'
import { PLATFORM_ROWS, linkSection, linkSectionText } from './blocks'
import { LIQUID_FIRST_NAME, UNSUBSCRIBE_LABEL, UNSUBSCRIBE_TEXT, lifecycleHtml } from './shell'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'signed-up-never-connected'
/**
 * Instagram first. Reordered here rather
 * than in `PLATFORM_ROWS`, which the welcome and connected-AI emails share.
 */
const INSTAGRAM = PLATFORM_ROWS.find((row) => row.label === 'Instagram')
const ROWS = INSTAGRAM ? [INSTAGRAM, ...PLATFORM_ROWS.filter((row) => row !== INSTAGRAM)] : PLATFORM_ROWS

/**
 * One step, said once. The old copy ("has nothing to post to yet. Pick one")
 * never said what
 * account's own recent posts (`get_post_context`), and nothing goes out
 * without them.
 */
const LEAD = 'One step gets Antwork working for you: connect the account you post on most. Each link opens that platform’s sign-in.'
const LABEL = 'Connect the account you post on most'
const AFTER =
  'Once it is connected, your AI drafts posts in your own voice, learned from your recent posts there. Nothing is published until you say so.'
/** Profiles cannot be posted to through Meta's API; only Pages can. */
const FACEBOOK = 'Facebook needs a Facebook Page you manage. Personal profiles cannot be posted to.'
const REPLY = 'Stuck on something? Reply and tell me, I read every one.'
const PREHEADER = 'Connect one account and your AI can draft for it in your voice.'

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
  // The workflow step is what sends; the library copy is only what new steps clone from.
  target: {
    kind: 'hog_flow_action',
    id: '01a0340a-ec0c-0000-9814-136d8920d601',
    actionId: 'email_user',
    libraryTemplateId: '01a03464-2128-0000-3000-cd12fe31202d',
  },
  subject: 'Connect the account you post on most',
  preheader: PREHEADER,
  html: lifecycleHtml(
    PREHEADER,
    [
      emailText(`Hi ${LIQUID_FIRST_NAME},`),
      emailText(LEAD),
      linkSection(LABEL, ROWS, 'en', CAMPAIGN),
      emailText(AFTER),
      emailText(FACEBOOK),
      emailText(REPLY, { last: true }),
      emailSignature(),
    ].join('\n'),
    {
      reason: 'You get this because you signed up for Antwork and have not connected an account.',
      campaign: 'signed-up-never-connected',
      unsubscribeLabel: UNSUBSCRIBE_LABEL,
    }
  ),
  text: [
    `Hi ${LIQUID_FIRST_NAME},`,
    '',
    LEAD,
    '',
    linkSectionText(LABEL, ROWS, 'en', CAMPAIGN),
    '',
    AFTER,
    '',
    FACEBOOK,
    '',
    REPLY,
    '',
    emailSignatureText(),
    '',
    UNSUBSCRIBE_TEXT,
  ].join('\n'),
}
