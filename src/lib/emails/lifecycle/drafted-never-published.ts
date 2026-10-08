import { emailCode, emailSignature, emailSignatureText, emailText } from '../../email-layout'
import { lifecycleHtml } from './shell'
import type { LifecycleEmail } from './types'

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
  target: { kind: 'messaging_template', id: '019feb8a-747b-0000-c687-d6d4185c57e0' },
  subject: 'Your draft is still sitting there',
  preheader: 'Antwork will never publish anything you did not ask it to.',
  html: lifecycleHtml('Antwork will never publish anything you did not ask it to.', [
    emailText('Hi,'),
    emailText(
      'You drafted something in Antwork a couple of days ago, but it has not gone out.'
    ),
    emailText(
      'That part is deliberate. Antwork will never publish anything you did not explicitly ask it to, so it is waiting on you.'
    ),
    emailText('Whenever you are ready, either of these works:'),
    emailCode('Publish it now.<br />Schedule it for tomorrow at 9am.'),
    emailText(
      'And if you are sitting on it because it is not quite right, just tell your AI what is off. Shorter, drop the hashtags is usually enough.'
    ),
    emailText('Was there something stopping you? I would genuinely like to know.', {
      last: true,
    }),
    emailSignature(),
  ].join('')),
  text: [
    'Hi,',
    '',
    'You drafted something in Antwork a couple of days ago, but it has not gone out.',
    '',
    'That part is deliberate. Antwork will never publish anything you did not explicitly ask it to, so it is waiting on you.',
    '',
    'Whenever you are ready, either of these works:',
    '',
    '    Publish it now.',
    '    Schedule it for tomorrow at 9am.',
    '',
    'And if you are sitting on it because it is not quite right, just tell your AI what is off. Shorter, drop the hashtags is usually enough.',
    '',
    'Was there something stopping you? I would genuinely like to know.',
    '',
    emailSignatureText(),
  ].join('\n'),
}
