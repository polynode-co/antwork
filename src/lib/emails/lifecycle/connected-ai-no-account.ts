import { emailText } from '../../email-layout'
import {
  PLATFORM_ROWS,
  linkSection,
  linkSectionText,
  promptSection,
  promptSectionText,
  type Locale,
} from './blocks'
import { bilingualEmail, liquidFirstName, type LocalizedEmail } from './shell'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'connected-ai-no-account'
const COPY = {
  en: {
    subject: 'Your AI is connected. Give it an account to post to.',
    preheader: 'One click on a platform below and your AI can post to it.',
    greeting: `Hi ${liquidFirstName('there')},`,
    lead: "{{ person.properties.mcp_client_name | default: 'Your AI' }} is connected to Antwork, but your workspace has no social account, so it has nowhere to post. Pick one:",
    label: 'Connect a social account',
    promptLabel: 'Then paste this into your AI',
    // No platform here: they have not connected one yet, and the list above offers eight.
    prompts: ['Draft my next post in my voice from my recent posts, about what I am working on this week.'],
    reply: 'Stuck on something? Reply and tell me, I read every one.',
    reason: 'You get this because you connected an AI to Antwork but no social account.',
  },
  es: {
    subject: 'Tu IA ya está conectada. Dale una cuenta en la que publicar.',
    preheader: 'Un clic en una de estas redes y tu IA podrá publicar en ella.',
    greeting: `Hola ${liquidFirstName('amigo')},`,
    lead: "Has conectado {{ person.properties.mcp_client_name | default: 'tu IA' }} a Antwork, pero tu espacio de trabajo no tiene ninguna red social, así que no tiene dónde publicar. Elige una:",
    label: 'Conecta una red social',
    promptLabel: 'Después pega esto en tu IA',
    prompts: ['Escribe un borrador de mi próximo post con mi voz, a partir de mis posts recientes, sobre lo que estoy haciendo esta semana.'],
    reply: '¿Te has atascado en algo? Responde y cuéntamelo, leo todos.',
    reason: 'Recibes esto porque conectaste una IA a Antwork pero ninguna red social.',
  },
}

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailText(c.greeting),
      emailText(c.lead),
      linkSection(c.label, PLATFORM_ROWS, locale, CAMPAIGN),
      promptSection(c.promptLabel, c.prompts),
      emailText(c.reply, { last: true }),
    ].join('\n'),
    text: [
      c.greeting,
      '',
      c.lead,
      '',
      linkSectionText(c.label, PLATFORM_ROWS, locale, CAMPAIGN),
      '',
      promptSectionText(c.promptLabel, c.prompts),
      '',
      c.reply,
    ].join('\n'),
  }
}

/**
 * Sent when someone connects an AI client to a workspace that has no social
 * account, and still has none an hour later.
 *
 * An hour, not the three days the workflow waits for a first draft: since
 * 2026-10-10 an early branch sends it (`wait_for_account`, then
 * `has_account_early` to skip people who already had accounts). Phones never
 * see the consent page's first-account step, which opens in a second tab
 * that broke the connector's sign-in there, so for them this email is that
 * step. Before that, it went out only after the three-day draft wait, via
 * `has_account`.
 *
 * The gap between the two workflows that already exist. "Signed up, never
 * connected" waits a day for any sign of life and counts `ai_client_connected`
 * as one, so this group exits it having connected nothing they can post to.
 * "Connected AI, never drafted" then picked them up three days later and told
 * them it "picks up your connected account and writes in your voice", which was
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
  ...bilingualEmail({ en: render('en'), es: render('es') }, { campaign: CAMPAIGN }),
}
