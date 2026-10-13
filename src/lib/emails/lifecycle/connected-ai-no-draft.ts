import { emailButtonSecondary, emailSignature, emailSignatureText, emailText } from '../../email-layout'
import { promptSection, promptSectionText } from './blocks'
import { LIQUID_FIRST_NAME, lifecycleHtml, liquidPlatformName, withUtm } from './shell'
import type { LifecycleEmail } from './types'

const CLIENT = "{{ person.properties.mcp_client_name | default: 'your AI' }}"
const PROMPT_LABEL = 'Paste into your AI'
/**
 * The platform they last connected, or "social" for someone with no
 * `last_connected_platform` yet ("my next social post" still reads). It used to say LinkedIn
 * to everyone, whatever they connected.
 *
 * `promptSection` escapes its prompts, which would turn the Liquid's quotes
 * into entities, so the prompts carry a plain slot and the Liquid goes in after.
 */
const SLOT = 'PLATFORMNAMESLOT'
const PLATFORM = liquidPlatformName('person.properties.last_connected_platform', 'social')
const fill = (rendered: string) => rendered.split(SLOT).join(PLATFORM)
const LEAD = `Your account is connected to ${CLIENT}. The fastest way to see what Antwork does is to ask it for a draft. Paste one of these:`
/**
 * Every prompt ends in a draft. People who signed
 */
const PROMPTS = [
  `Draft my next ${SLOT} post in my voice, about what I am working on this week. Show it to me before anything goes out.`,
  `Read my recent ${SLOT} posts, suggest three ideas for the next one, then draft the best one.`,
  `Plan my ${SLOT} posts for next week and show me the drafts before scheduling anything.`,
]
const NOTE = 'Nothing is published until you say so.'
const COMPOSE_URL = withUtm('https://antwork.io/home?to=compose', {
  campaign: 'connected-ai-no-draft',
  content: 'open-compose',
})
const CTA = 'Or write it in Antwork'
const REPLY = 'Stuck on something? Reply and tell me, I read every one.'
const PREHEADER = 'One sentence to your AI gets you a first draft in your own voice.'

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
  subject: 'Your first post is one sentence away',
  preheader: PREHEADER,
  html: lifecycleHtml(
    PREHEADER,
    [
      emailText(`Hi ${LIQUID_FIRST_NAME},`),
      emailText(LEAD),
      fill(promptSection(PROMPT_LABEL, PROMPTS)),
      emailText(NOTE),
      emailButtonSecondary(COMPOSE_URL, CTA),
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
    fill(promptSectionText(PROMPT_LABEL, PROMPTS)),
    '',
    NOTE,
    '',
    `${CTA}: ${COMPOSE_URL}`,
    '',
    REPLY,
    '',
    emailSignatureText(),
  ].join('\n'),
}
