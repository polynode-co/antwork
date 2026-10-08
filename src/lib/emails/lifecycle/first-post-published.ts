import { emailCode, emailSignature, emailSignatureText, emailText } from '../../email-layout'
import { lifecycleHtml } from './shell'
import type { LifecycleEmail } from './types'

/**
 * Sent once, the first time someone publishes through Antwork.
 *
 * No wait node in the workflow: the moment is the message. Masked per person
 * with a three-year TTL so it can only ever send once.
 */
export const firstPostPublished: LifecycleEmail = {
  key: 'first-post-published',
  name: 'Milestone — first post published',
  target: { kind: 'messaging_template', id: '019feb8a-a0c4-0000-fada-037ffa2c30e6' },
  subject: 'Your first post went out',
  preheader: 'The part that actually saves time is batching a week at once.',
  html: lifecycleHtml(
    'The part that actually saves time is batching a week at once.',
    [
      emailText('Hi,'),
      emailText(
        'Your first post just went live through Antwork. I still get a small kick every time that happens, so thank you.'
      ),
      emailText('If you want the part that actually saves time, it is batching:'),
      emailCode('Plan a week of posts about what I am working on, and schedule them.'),
      emailText(
        'It will space them sensibly and show you the calendar before anything goes out.'
      ),
      emailText(
        'One thing. If anything about that first post was off, the timing, the voice, the formatting, I would really like to hear it. Early feedback is what I build from.',
        { last: true }
      ),
      emailSignature(),
    ].join('')
  ),
  text: [
    'Hi,',
    '',
    'Your first post just went live through Antwork. I still get a small kick every time that happens, so thank you.',
    '',
    'If you want the part that actually saves time, it is batching:',
    '',
    '    Plan a week of posts about what I am working on, and schedule them.',
    '',
    'It will space them sensibly and show you the calendar before anything goes out.',
    '',
    'One thing. If anything about that first post was off, the timing, the voice, the formatting, I would really like to hear it. Early feedback is what I build from.',
    '',
    emailSignatureText(),
  ].join('\n'),
}
