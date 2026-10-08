import { emailButton, emailSignature, emailSignatureText, emailText } from '../../email-layout'
import { LIQUID_FIRST_NAME, lifecycleHtml } from './shell'
import type { LifecycleEmail } from './types'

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
  subject: 'One step left on your Antwork account',
  preheader: 'Connecting one social account takes about thirty seconds.',
  html: lifecycleHtml('Connecting one social account takes about thirty seconds.', [
    emailText(`Hi ${LIQUID_FIRST_NAME},`),
    emailText(
      'You created an Antwork account but have not connected a social account yet, so there is nothing for it to post to.'
    ),
    emailText(
      'That is the one step everything else depends on, and it takes about thirty seconds. Pick a platform, approve the permissions, done.'
    ),
    emailButton('https://antwork.io/home', 'Connect an account'),
    emailText(
      'Once one is connected, you can ask your AI for a post and it drafts in your own voice, learned from what that account has already published. No dashboard to learn.'
    ),
    emailText(
      'And if something went wrong on the way, or you tried and it did not work, just hit reply and tell me what happened. I read every one myself.',
      { last: true }
    ),
    emailSignature(),
  ].join('')),
  text: [
    `Hi ${LIQUID_FIRST_NAME},`,
    '',
    'You created an Antwork account but have not connected a social account yet, so there is nothing for it to post to.',
    '',
    'That is the one step everything else depends on, and it takes about thirty seconds. Pick a platform, approve the permissions, done.',
    '',
    'https://antwork.io/home',
    '',
    'Once one is connected, you can ask your AI for a post and it drafts in your own voice, learned from what that account has already published. No dashboard to learn.',
    '',
    'And if something went wrong on the way, or you tried and it did not work, just hit reply and tell me what happened. I read every one myself.',
    '',
    emailSignatureText(),
  ].join('\n'),
}
