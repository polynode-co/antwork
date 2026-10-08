import { emailCode, emailSignature, emailSignatureText, emailText } from '../../email-layout'
import { lifecycleHtml } from './shell'
import type { LifecycleEmail } from './types'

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
  target: { kind: 'messaging_template', id: '019feb8a-2566-0000-23ae-4769a88b9a2e' },
  subject: 'Did Antwork work for you?',
  preheader: 'Did something break, or was it just not obvious what to do next?',
  html: lifecycleHtml(
    'Did something break, or was it just not obvious what to do next?',
    [
      emailText('Hi,'),
      emailText(
        "You connected {{ person.properties.mcp_client_name | default: 'your AI' }} to Antwork a few days ago, but nothing has been drafted since."
      ),
      emailText(
        'I built this thing, so I would rather ask than guess. Did something break, or was it just not obvious what to do next?'
      ),
      emailText('If it is the second one, the whole product is one sentence to your AI. Something like:'),
      emailCode('Draft a LinkedIn post about what I shipped this week.'),
      emailText(
        'There is no dashboard to learn. It picks up your connected account and writes in your voice.'
      ),
      emailText(
        'If it is the first one, just hit reply and tell me what happened. I read every reply myself.',
        { last: true }
      ),
      emailSignature(),
    ].join('')
  ),
  text: [
    'Hi,',
    '',
    "You connected {{ person.properties.mcp_client_name | default: 'your AI' }} to Antwork a few days ago, but nothing has been drafted since.",
    '',
    'I built this thing, so I would rather ask than guess. Did something break, or was it just not obvious what to do next?',
    '',
    'If it is the second one, the whole product is one sentence to your AI. Something like:',
    '',
    '    Draft a LinkedIn post about what I shipped this week.',
    '',
    'There is no dashboard to learn. It picks up your connected account and writes in your voice.',
    '',
    'If it is the first one, just hit reply and tell me what happened. I read every reply myself.',
    '',
    emailSignatureText(),
  ].join('\n'),
}
