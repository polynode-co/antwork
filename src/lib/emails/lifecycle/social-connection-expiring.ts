import {
  emailButton,
  emailHeading,
  emailSignature,
  emailSignatureText,
  emailText,
} from '../../email-layout'
import { LIQUID_PLATFORM_NAME, lifecycleHtml, withUtm } from './shell'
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
const RECONNECT_URL = withUtm('https://antwork.io/workspace/{{ event.properties.workspace_id }}/socials', {
  campaign: 'social-connection-expiring',
  content: 'reconnect',
})

/** "expires in N days" or "has expired", decided per send. */
const EXPIRY_CLAUSE =
  '{% if event.properties.days_left > 0 %}expires in {{ event.properties.days_left }} days{% else %}has expired{% endif %}'

/** The account's own name when the event carried one, else "this account". */
const ACCOUNT_REF =
  "{% if event.properties.account_name %}<strong style='color:#1A1A1A;font-weight:600;'>{{ event.properties.account_name }}</strong>{% else %}this account{% endif %}"

const ACCOUNT_REF_TEXT =
  '{% if event.properties.account_name %}{{ event.properties.account_name }}{% else %}this account{% endif %}'

/** Only the reader can renew it: the platform requires their sign-in. */
const LEAD = `Scheduled posts to ${ACCOUNT_REF} will fail until you reconnect. Only you can do it, and it takes ten seconds.`
const LEAD_TEXT = `Scheduled posts to ${ACCOUNT_REF_TEXT} will fail until you reconnect. Only you can do it, and it takes ten seconds.`
const REPLY = 'Getting this more often than seems right? Reply, that is a bug I want to know about.'
const PREHEADER = 'Ten seconds, and your scheduled posts keep going out.'

export const socialConnectionExpiring: LifecycleEmail = {
  key: 'social-connection-expiring',
  name: 'Social connection expiring',
  target: {
    kind: 'hog_flow_action',
    id: '01a058ad-05b3-0000-a28d-bc85e0b2d6da',
    actionId: 'email_user',
  },
  subject: `Your ${LIQUID_PLATFORM_NAME} connection ${EXPIRY_CLAUSE}`,
  preheader: PREHEADER,
  html: lifecycleHtml(
    PREHEADER,
    [
      emailHeading(`Your ${LIQUID_PLATFORM_NAME} connection ${EXPIRY_CLAUSE}`),
      emailText(LEAD),
      emailButton(RECONNECT_URL, `Reconnect ${LIQUID_PLATFORM_NAME}`),
      emailText(REPLY, { last: true }),
      emailSignature(),
    ].join('\n'),
    { reason: 'You get this because a connected account needs attention.', campaign: 'social-connection-expiring' }
  ),
  text: [
    `Your ${LIQUID_PLATFORM_NAME} connection ${EXPIRY_CLAUSE}`,
    '',
    LEAD_TEXT,
    '',
    `Reconnect ${LIQUID_PLATFORM_NAME}: ${RECONNECT_URL}`,
    '',
    REPLY,
    '',
    emailSignatureText(),
  ].join('\n'),
}
