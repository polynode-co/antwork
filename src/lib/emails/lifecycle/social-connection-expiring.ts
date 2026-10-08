import { emailButton, emailSignature,
  emailSignatureText, emailText } from '../../email-layout'
import { LIQUID_FIRST_NAME, LIQUID_PLATFORM_NAME, lifecycleHtml } from './shell'
import type { LifecycleEmail } from './types'

/**
 * Sent when a social token is about to die and only the user can fix it.
 *
 * The one lifecycle email that is not a milestone: reconnection recurs by design
 * — every 60 days on Instagram and Threads, annually on TikTok and Pinterest —
 * so its workflow masks per person AND platform on a 45-day TTL rather than the
 * three-year mask the other four use.
 *
 * Its copy is the only one that reads `event.properties`, which is why it lives
 * inline in the workflow rather than in the shared content library.
 */
const RECONNECT_URL = 'https://antwork.io/workspace/{{ event.properties.workspace_id }}/socials'

/** "expires in N days" or "has expired", decided per send. */
const EXPIRY_CLAUSE =
  '{% if event.properties.days_left > 0 %}expires in {{ event.properties.days_left }} days{% else %}has expired{% endif %}'

/** The account's own name, when the event carried one. */
const ACCOUNT_CLAUSE =
  "{% if event.properties.account_name %} for <strong style='color:#1A1A1A;font-weight:600;'>{{ event.properties.account_name }}</strong>{% endif %}"

const ACCOUNT_CLAUSE_TEXT =
  '{% if event.properties.account_name %} for {{ event.properties.account_name }}{% endif %}'

export const socialConnectionExpiring: LifecycleEmail = {
  key: 'social-connection-expiring',
  name: 'Social connection expiring',
  target: {
    kind: 'hog_flow_action',
    id: '01a058ad-05b3-0000-a28d-bc85e0b2d6da',
    actionId: 'email_user',
  },
  subject: `Your ${LIQUID_PLATFORM_NAME} connection needs reconnecting`,
  preheader: 'Reconnecting takes about ten seconds, and only you can do it.',
  html: lifecycleHtml('Reconnecting takes about ten seconds, and only you can do it.', [
    emailText(`Hi ${LIQUID_FIRST_NAME},`),
    emailText(
      `Your ${LIQUID_PLATFORM_NAME} connection${ACCOUNT_CLAUSE} ${EXPIRY_CLAUSE}, and Antwork cannot renew it on its own. Only you can, and it takes about ten seconds.`
    ),
    emailButton(RECONNECT_URL, `Reconnect ${LIQUID_PLATFORM_NAME}`),
    emailText(
      'Anything scheduled to that account will fail until it is reconnected, so it is worth doing before your next post goes out.'
    ),
    emailText(
      'Some platforms make you do this periodically no matter what we build. Others should never need it, and if you are getting this more often than feels reasonable, tell me. That is a bug on my side and I want to know.',
      { last: true }
    ),
    emailSignature(),
  ].join('')),
  text: [
    `Hi ${LIQUID_FIRST_NAME},`,
    '',
    `Your ${LIQUID_PLATFORM_NAME} connection${ACCOUNT_CLAUSE_TEXT} ${EXPIRY_CLAUSE}, and Antwork cannot renew it on its own. Only you can, and it takes about ten seconds.`,
    '',
    `Reconnect here: ${RECONNECT_URL}`,
    '',
    'Anything scheduled to that account will fail until it is reconnected, so it is worth doing before your next post goes out.',
    '',
    'Some platforms make you do this periodically no matter what we build. Others should never need it, and if you are getting this more often than feels reasonable, tell me. That is a bug on my side and I want to know.',
    '',
    emailSignatureText(),
  ].join('\n'),
}
