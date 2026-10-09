import { emailSignature, emailSignatureText, emailText } from '../../email-layout'
import { promptSection, promptSectionText } from './blocks'
import { LIQUID_FIRST_NAME, lifecycleHtml } from './shell'
import type { LifecycleEmail } from './types'

const CLIENT = "{{ person.properties.mcp_client_name | default: 'your AI' }}"
const LEAD = `Your account is connected to ${CLIENT}. Paste any of these into it and see what you get:`
const PROMPT_LABEL = 'Paste into your AI'
/** Each works on a fresh workspace with one account and no history in Antwork. */
const PROMPTS = [
  'Look at my last 10 posts and tell me which one performed best and why.',
  'Draft a LinkedIn post about what I shipped this week.',
  'Plan three posts for next week and show me the drafts before scheduling anything.',
]
const NOTE = 'Nothing is published until you say so.'
const REPLY = 'Stuck on something? Reply and tell me, I read every one.'
const PREHEADER = 'Three prompts that work on your account as it is.'

/**
 * Sent when someone connects an AI client and has not drafted within three days.
 *
 * Triggered on `ai_client_connected`, deliberately not on `mcp_session_started`:
 * that fires on the JSON-RPC initialize handshake with a 30-minute dedupe, so it
 * measures the client process starting rather than any intent.
 */
export const connectedAiNoDraft: LifecycleEmail = {
  key: 'connected-ai-no-draft',
  name: 'Activation — connected AI, no draft yet',
  // The workflow step is what sends; the library copy is only what new steps clone from.
  target: {
    kind: 'hog_flow_action',
    id: '019feb7f-5751-0000-0407-e74ea5c187e0',
    actionId: 'alert_iker',
    libraryTemplateId: '019feb8a-2566-0000-23ae-4769a88b9a2e',
  },
  subject: 'Three things to ask your AI today',
  preheader: PREHEADER,
  html: lifecycleHtml(
    PREHEADER,
    [
      emailText(`Hi ${LIQUID_FIRST_NAME},`),
      emailText(LEAD),
      promptSection(PROMPT_LABEL, PROMPTS),
      emailText(NOTE),
      emailText(REPLY, { last: true }),
      emailSignature(),
    ].join('\n'),
    { reason: 'You get this because you connected an AI to Antwork and have not drafted yet.', campaign: 'connected-ai-no-draft' }
  ),
  text: [
    `Hi ${LIQUID_FIRST_NAME},`,
    '',
    LEAD,
    '',
    promptSectionText(PROMPT_LABEL, PROMPTS),
    '',
    NOTE,
    '',
    REPLY,
    '',
    emailSignatureText(),
  ].join('\n'),
}
