import { aiChatUrl } from '../../ai-chat-url'
import { emailButton, emailCode, emailMonoLabel, emailText, escapeHtml } from '../../email-layout'
import { INSTAGRAM_FIRST_ROWS, linkSection, linkSectionText, type LinkRow, type Locale } from './blocks'
import { bilingualEmail, liquidGreeting, type LocalizedEmail } from './shell'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'connected-ai-no-account'

/** Every platform, Instagram first, with Facebook named for what it posts to: a Page. */
const FACEBOOK_PAGE: Record<Locale, string> = { en: 'Facebook Page', es: 'Página de Facebook' }
const rows = (locale: Locale): LinkRow[] =>
  INSTAGRAM_FIRST_ROWS.map((row) => (row.label === 'Facebook' ? { ...row, label: FACEBOOK_PAGE[locale] } : row))

/** The AI client they connected, by name, or a fallback in their language. */
const client = (fallback: string) => `{{ person.properties.mcp_client_name | default: '${fallback}' }}`

/**
 * A phone, by the OS of the last browser PostHog saw them in. For this group
 * that is the consent page they approved the connector on, an hour earlier.
 * `iOS` / `Android` are the values the Claude apps' sign-in sheet reports.
 * Unset falls to the desktop copy, which reads fine on a phone too.
 */
const IS_PHONE = "person.properties['$os'] == 'iOS' or person.properties['$os'] == 'Android'"
const phoneOnly = (body: string) => `{% if ${IS_PHONE} %}${body}{% endif %}`

/**
 * One action, said first. The old copy ("Give it an account to post to. Pick
 * one") asked for a choice before saying why. Someone in this group may have
 * approved the connector on a phone, where the consent page skips its first-account step, so the email is that
 * step for them: it says it works from the phone, and the phone branch says
 * what the link will ask for (an Antwork sign-in, which that phone's browser
 * has never had).
 *
 * The "ask your AI" line is real: `get_connection_urls` returns signed
 * connect links, so it needs no web sign-in at all.
 */
const COPY = {
  en: {
    subject: 'Connect the account you post on. It takes a minute, even from your phone.',
    preheader: 'Tap a platform below and sign in. Your AI can then draft for it in your voice.',
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    lead: `${client('Your AI')} is connected to Antwork, but it has nowhere to post yet. One step left: connect the account you post on most. It takes about a minute, and works from your phone too.`,
    phone: `On your phone: tap a platform, sign in to Antwork with the email you used in ${client('your AI')}, and you go straight on to that platform's sign-in.`,
    label: 'Connect the account you post on most',
    after: `Once it is connected, ${client('your AI')} drafts posts in your own voice, learned from your recent posts there. Nothing is published until you say so.`,
    /** Profiles cannot be posted to through Meta's API; only Pages can. */
    facebook: 'Facebook needs a Page you manage: personal profiles cannot be posted to.',
    ask: `Or ask ${client('your AI')}: “Connect my Instagram to Antwork”. It replies with the link.`,
    reply: 'Stuck on something? Reply and tell me, I read every one.',
    reason: 'You get this because you connected an AI to Antwork but no social account.',
  },
  es: {
    subject: 'Conecta la cuenta en la que publicas. Es un minuto, también desde el móvil.',
    preheader: 'Toca una red e inicia sesión. Tu IA podrá escribir borradores con tu voz.',
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    lead: `Has conectado ${client('tu IA')} a Antwork, pero aún no tiene dónde publicar. Te queda un paso: conecta la cuenta en la que más publicas. Es cosa de un minuto, y funciona también desde el móvil.`,
    phone: `Desde el móvil: toca una red, entra en Antwork con el correo que usaste en ${client('tu IA')} y pasarás directamente al inicio de sesión de esa red.`,
    label: 'Conecta la cuenta en la que más publicas',
    after: `Una vez conectada, ${client('tu IA')} escribe borradores con tu propia voz, aprendida de tus posts recientes en esa cuenta. No se publica nada hasta que tú lo digas.`,
    facebook: 'Facebook necesita una página que gestiones: no se puede publicar en perfiles personales.',
    ask: `O pídeselo a ${client('tu IA')}: «Conecta mi Instagram a Antwork». Te responde con el enlace.`,
    reply: '¿Te has atascado en algo? Responde y cuéntamelo, leo todos.',
    reason: 'Recibes esto porque conectaste una IA a Antwork pero ninguna red social.',
  },
}

/**
 * Set on the person by the first tool call of any AI client
 * (`_last_tool_person_properties`, agent-service/app/analytics/mcp_sdk.py), so
 * it is absent for everyone whose AI never called Antwork at all.
 *
 * A reader of this email can be in that case (#3225). A first call usually comes within
 * minutes of approving, so by the hour this email waits, one who has not called is not about
 * to. They approved on the consent page, which hands straight back to the AI (Claude and
 * ChatGPT never show our "try this first" card), and may never load an Antwork page again.
 * The old copy did not reach them: its links all start with an Antwork web sign-in,
 * a page they had already left.
 *
 * So for them the email's one job is to get the first message into the chat.
 * Claude and ChatGPT take a prefilled new chat by link (`aiChatUrl`); the AI
 * then answers with the signed connect links (#3223), with no web sign-in at all.
 */
const ASKED_AI = 'person.properties.mcp_last_tool_at'
const askedBranch = (asked: string, never: string) => `{% if ${ASKED_AI} %}${asked}{% else %}${never}{% endif %}`

/** The clients with a prefilled-chat link, by the exact name they register with. */
const CHAT_CLIENTS = [
  { name: 'Claude', id: 'claude-desktop' },
  { name: 'ChatGPT', id: 'chatgpt' },
] as const
const CLIENT_NAME = 'person.properties.mcp_client_name'

const CHAT_COPY = {
  en: {
    // The subject names the result; the preheader says how to get there.
    subject: 'Your first post is one message away',
    preheader: `One message to ${client('your AI')} gets you the link to connect the account you post on. Then it can draft your first post.`,
    lead: `${client('Your AI')} is connected to Antwork, but it has not been asked anything yet. Antwork works inside the chat: start a new chat and send the message below. It replies with the link to connect the account you post on, and that works from your phone too.`,
    /** Names Antwork, so the AI reaches for its tools rather than answering from memory. */
    prompt: 'Use Antwork to give me the links that connect my social accounts.',
    open: (name: string) => `Open ${name} with this message`,
    label: 'The message',
    other: 'Send this in a new chat',
    web: 'Or connect it on the web',
  },
  es: {
    subject: 'Tu primer post está a un mensaje',
    // No adjective on the name: "Claude" and "tu IA" would need different genders.
    preheader: `Un mensaje a ${client('tu IA')} y tienes el enlace para conectar la cuenta en la que publicas. Después puede escribir el borrador de tu primer post.`,
    lead: `Has conectado ${client('tu IA')} a Antwork, pero aún no le has pedido nada. Antwork funciona dentro del chat: abre un chat nuevo y envía el mensaje de abajo. Te responde con el enlace para conectar la cuenta en la que publicas, también desde el móvil.`,
    prompt: 'Usa Antwork para darme los enlaces que conectan mis redes sociales.',
    open: (name: string) => `Abrir ${name} con este mensaje`,
    label: 'El mensaje',
    other: 'Envía esto en un chat nuevo',
    web: 'O conéctala en la web',
  },
}

/** `{% if Claude %}…{% elsif ChatGPT %}…{% else %}…{% endif %}`, on the client they connected. */
function clientBranch(perClient: (client: (typeof CHAT_CLIENTS)[number]) => string, fallback: string): string {
  const arms = CHAT_CLIENTS.map(
    (client, i) => `{% ${i === 0 ? 'if' : 'elsif'} ${CLIENT_NAME} == '${client.name}' %}${perClient(client)}`
  )
  return `${arms.join('')}{% else %}${fallback}{% endif %}`
}

const chatUrl = (id: (typeof CHAT_CLIENTS)[number]['id'], prompt: string) => aiChatUrl(id, prompt) as string

function renderChat(locale: Locale): Omit<LocalizedEmail, 'reason'> {
  const c = COPY[locale]
  const k = CHAT_COPY[locale]
  const code = emailCode(escapeHtml(k.prompt))
  return {
    subject: k.subject,
    preheader: k.preheader,
    body: [
      emailText(c.greeting),
      emailText(k.lead),
      clientBranch(
        (client) =>
          `${emailButton(chatUrl(client.id, k.prompt), k.open(client.name))}\n<div style="margin:0 0 8px;">${emailMonoLabel(k.label)}</div>\n${code}`,
        `<div style="margin:0 0 8px;">${emailMonoLabel(k.other)}</div>\n${code}`
      ),
      linkSection(k.web, rows(locale), locale, CAMPAIGN),
      emailText(c.facebook),
      emailText(c.reply, { last: true }),
    ].join('\n'),
    text: [
      c.greeting,
      '',
      k.lead,
      '',
      clientBranch(
        (client) => `${k.open(client.name)}: ${chatUrl(client.id, k.prompt)}\n\n${k.label}:\n\n    ${k.prompt}`,
        `${k.other}:\n\n    ${k.prompt}`
      ),
      '',
      linkSectionText(k.web, rows(locale), locale, CAMPAIGN),
      '',
      c.facebook,
      '',
      c.reply,
    ].join('\n'),
  }
}

/** The connect-first copy for a reader whose AI has used Antwork, the chat-first one for the rest. */
function render(locale: Locale): LocalizedEmail {
  const connect = renderConnect(locale)
  const chat = renderChat(locale)
  return {
    subject: askedBranch(connect.subject, chat.subject),
    preheader: askedBranch(connect.preheader, chat.preheader),
    reason: connect.reason,
    body: askedBranch(connect.body, chat.body),
    text: askedBranch(connect.text, chat.text),
  }
}

function renderConnect(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailText(c.greeting),
      emailText(c.lead),
      phoneOnly(emailText(c.phone)),
      linkSection(c.label, rows(locale), locale, CAMPAIGN, { size: 'large' }),
      emailText(c.facebook),
      emailText(c.after),
      emailText(c.ask),
      emailText(c.reply, { last: true }),
    ].join('\n'),
    text: [
      c.greeting,
      '',
      c.lead,
      '',
      phoneOnly(`${c.phone}\n\n`) + linkSectionText(c.label, rows(locale), locale, CAMPAIGN),
      '',
      c.facebook,
      '',
      c.after,
      '',
      c.ask,
      '',
      c.reply,
    ].join('\n'),
  }
}

/**
 * Sent when someone connects an AI client to a workspace that has no social
 * account, and still has none an hour later. A reader whose AI never called a
 * tool gets the chat-first copy instead (`askedBranch`, #3225).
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
 * An AI client with no social account behind it has nothing to do, and a user with real tool
 * use has at least one account.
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
  sender: 'iker',
  ...bilingualEmail({ en: render('en'), es: render('es') }, { campaign: CAMPAIGN }),
}
