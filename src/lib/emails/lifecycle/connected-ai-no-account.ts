import { emailButton, emailCode, emailSignature,
  emailSignatureText, emailText } from '../../email-layout'
import { LIQUID_FIRST_NAME, lifecycleHtml, withUtm } from './shell'
import type { LifecycleEmail } from './types'

/**
 * Sent when someone connects an AI client to a workspace that has no social
 * account, and still has none a day later.
 *
 * The gap between the two workflows that already exist. "Signed up, never
 * connected" waits a day for any sign of life and counts `ai_client_connected`
 * as one, so this group exits it having connected nothing they can post to.
 * "Connected AI, never drafted" then picks them up three days later and tells
 * them it "picks up your connected account and writes in your voice", which is
 * advice that cannot work for a workspace with no account. So the people whose
 * activation is furthest along on the hard half get the one message that
 * assumes they already did the easy half.
 *
 *
 * Deliberately not a variant of `connected-ai-no-draft`: that one asks an open
 * question because we genuinely do not know what went wrong. Here we do know,
 * so it names the missing step instead of asking.
 */
export const connectedAiNoAccount: LifecycleEmail = {
  key: 'connected-ai-no-account',
  name: 'Activation — connected AI, no social account',
  // Wired 2026-09-07 as the fall-through branch of "Connected AI, never
  // drafted", so the two emails are mutually exclusive by construction rather
  // than by two workflows agreeing with each other. The branch tests
  // `social_count > 0`; that property is absent rather than 0 for a person
  // with no accounts, so unset falls through to here.
  target: {
    kind: 'hog_flow_action',
    id: '019feb7f-5751-0000-0407-e74ea5c187e0',
    actionId: 'email_no_account',
  },
  subject: 'Your AI is connected. It has nowhere to post yet.',
  preheader: 'One social account, about thirty seconds, and the rest already works.',
  html: lifecycleHtml('One social account, about thirty seconds, and the rest already works.', [
    emailText(`Hi ${LIQUID_FIRST_NAME},`),
    emailText(
      "You connected {{ person.properties.mcp_client_name | default: 'your AI' }} to Antwork, which is the fiddly half and it is done."
    ),
    emailText(
      'There is no social account on your workspace yet though. So if you ask for a post, there is nothing for it to publish to, and you get an error instead of a draft. That is the only step left.'
    ),
    emailButton(
      withUtm('https://antwork.io/home', {
        campaign: 'connected-ai-no-account',
        content: 'connect',
      }),
      'Connect an account'
    ),
    emailText(
      'Pick a platform, approve the permissions, done. Then go back to your AI and ask it for something like:'
    ),
    emailCode('Draft a LinkedIn post about what I shipped this week.'),
    emailText(
      'It reads what that account has already published and drafts in that voice, so you start from something that already sounds like you and edit from there.'
    ),
    emailText(
      'If you got as far as connecting your AI and then hit something confusing, hit reply and tell me what it was. I read every reply myself.',
      { last: true }
    ),
    emailSignature(),
  ].join('')),
  text: [
    `Hi ${LIQUID_FIRST_NAME},`,
    '',
    "You connected {{ person.properties.mcp_client_name | default: 'your AI' }} to Antwork, which is the fiddly half and it is done.",
    '',
    'There is no social account on your workspace yet though. So if you ask for a post, there is nothing for it to publish to, and you get an error instead of a draft. That is the only step left.',
    '',
    `Connect an account: ${withUtm('https://antwork.io/home', {
      campaign: 'connected-ai-no-account',
      content: 'connect',
    })}`,
    '',
    'Pick a platform, approve the permissions, done. Then go back to your AI and ask it for something like:',
    '',
    '    Draft a LinkedIn post about what I shipped this week.',
    '',
    'It reads what that account has already published and drafts in that voice, so you start from something that already sounds like you and edit from there.',
    '',
    'If you got as far as connecting your AI and then hit something confusing, hit reply and tell me what it was. I read every reply myself.',
    '',
    emailSignatureText(),
  ].join('\n'),
}
