/**
 * The welcome email, in both locales.
 *
 * It used to be a Resend send fired by a `keepalive` fetch from the browser on
 * `onAuthStateChanged`, latched against double-sends by a Firestore transaction.
 * That trigger could only ever reach people who opened the web app, so the
 * accounts this product is repositioned around — the ones that come into
 * existence at the MCP OAuth token exchange and never load a page — got no
 * welcome at all, while already receiving the "signed up, never connected"
 * nudge from a workflow keyed on the same `sign_up` event.
 *
 * So it moved to that same trigger. PostHog's `trigger_masking` on
 * `{person.id}` does what `claimWelcomeEmail` did by hand, and the copy branches
 * on `signup_surface` rather than pretending everyone arrived through a browser.
 */
import { emailMonoLabel, emailSignature, emailSignatureText, emailText, escapeHtml } from '../../email-layout'
import { surfaceColors } from '../../colors'
import { CONNECT_PARAM, type ConnectPlatform } from '../../connections/connect-intent'
import { LIQUID_IS_MCP, liquidFirstName, lifecycleHtml, withUtm } from './shell'
import type { LifecycleEmail } from './types'

const { ink, inkSoft, rule, ruleStrong } = surfaceColors

const SANS =
  "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"

interface Row {
  label: string
  logo: string
  href: (locale: 'en' | 'es') => string
  /** For a logo that is not square. */
  height?: number
}

/**
 * Each opens that platform's OAuth screen: `/login` passes a signed-in reader
 * straight on to `returnUrl` (and signs anyone else in first), `/home`
 * forwards `?connect=`, and Connections starts the connect itself.
 */
function platformRow(slug: ConnectPlatform, label: string): Row {
  return {
    label,
    logo: `/email/platforms/${slug}.png`,
    href: (locale) => {
      const login = locale === 'es' ? 'https://antwork.io/es/login' : 'https://antwork.io/login'
      const returnUrl = encodeURIComponent(`/home?${CONNECT_PARAM}=${slug}`)
      return withUtm(`${login}?returnUrl=${returnUrl}`, {
        campaign: 'welcome',
        content: `connect-${slug}`,
      })
    },
  }
}

const PLATFORMS: Row[] = [
  platformRow('linkedin', 'LinkedIn'),
  platformRow('x', 'X'),
  platformRow('instagram', 'Instagram'),
  platformRow('facebook', 'Facebook'),
  platformRow('threads', 'Threads'),
  platformRow('tiktok', 'TikTok'),
  platformRow('youtube', 'YouTube'),
  platformRow('pinterest', 'Pinterest'),
]

/**
 * The client's `/automate/<slug>` setup page. `utm_content` is the slug, so
 * the clicks also say which AI tool people actually reach for.
 */
function clientRow(slug: string, label: string, logo: string, height?: number): Row {
  return {
    label,
    logo,
    height,
    href: (locale) =>
      withUtm(`https://antwork.io${locale === 'es' ? '/es' : ''}/automate/${slug}`, {
        campaign: 'welcome',
        content: slug,
      }),
  }
}

/** Logos are the install picker's, as PNGs: Gmail and Outlook drop SVG. */
const CLIENTS: Row[] = [
  clientRow('claude-code', 'Claude Code', '/claude-code-bot-icon.png', 16),
  clientRow('claude-desktop', 'Claude Desktop', '/claude-logo.png'),
  clientRow('chatgpt', 'ChatGPT', '/mcp-clients/chatgpt-logo.png'),
  // No /automate page for Codex: Connections' install picker has its command.
  {
    label: 'Codex',
    logo: '/mcp-clients/codex-logo.png',
    href: () => withUtm('https://antwork.io/home', { campaign: 'welcome', content: 'codex' }),
  },
  clientRow('cursor', 'Cursor', '/cursor-logo.png'),
  clientRow('vscode', 'VS Code', '/vscode-logo.png'),
  clientRow('gemini-cli', 'Gemini CLI', '/mcp-clients/gemini-logo.png'),
  clientRow('openclaw', 'OpenClaw', '/openclaw-logo.png'),
]

interface WelcomeCopy {
  subject: string
  preheader: string
  greeting: string
  /** What Antwork is, in one line, for someone with no AI connected yet. */
  intro: string
  /** For someone who connected their AI on the way in. */
  introMcp: string
  accountsLabel: string
  aiLabel: string
  outro: string
  reply: string
}

const COPY: Record<'en' | 'es', WelcomeCopy> = {
  en: {
    subject: 'welcome to antwork',
    preheader: 'Two clicks and your AI can publish to your socials.',
    greeting: `Hey ${liquidFirstName('there')},`,
    intro: 'Antwork lets your AI publish, schedule and analyze your social posts. Two steps:',
    introMcp: 'Your AI is already connected. One step left:',
    accountsLabel: 'Connect a social account',
    aiLabel: 'Connect your AI',
    outro: 'Then ask your AI to write and publish a post.',
    reply: 'Questions? Just reply, I read every one.',
  },
  es: {
    subject: 'bienvenido a antwork',
    preheader: 'Dos clics y tu IA podrá publicar en tus redes.',
    greeting: `Hey ${liquidFirstName('amigo')},`,
    intro: 'Antwork permite a tu IA publicar, programar y analizar tus posts. Dos pasos:',
    introMcp: 'Tu IA ya está conectada. Te queda un paso:',
    accountsLabel: 'Conecta una red social',
    aiLabel: 'Conecta tu IA',
    outro: 'Después pide a tu IA que escriba y publique un post.',
    reply: '¿Dudas? Responde a este email, leo todos.',
  },
}

/** One row per item: logo, name, arrow, the whole row a link. */
function linkList(rows: Row[], locale: 'en' | 'es'): string {
  const trs = rows.map((row, index) => {
    const href = escapeHtml(row.href(locale))
    const border = index === rows.length - 1 ? '' : `border-bottom:1px solid ${rule};`
    const cell = `padding:10px 0;${border}`
    const h = row.height ?? 20
    return `<tr>
    <td width="32" valign="middle" style="${cell}"><a href="${href}" style="text-decoration:none;"><img src="https://antwork.io${row.logo}" alt="" width="20" height="${h}" style="display:block;width:20px;height:${h}px;border:0;" /></a></td>
    <td valign="middle" style="${cell}"><a href="${href}" style="font-family:${SANS};font-size:14px;font-weight:500;color:${ink};text-decoration:none;">${row.label}</a></td>
    <td width="20" align="right" valign="middle" style="${cell}"><a href="${href}" style="font-family:${SANS};font-size:14px;color:${inkSoft};text-decoration:none;">&rarr;</a></td>
  </tr>`
  })
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 24px;border-top:1px solid ${ruleStrong};border-bottom:1px solid ${ruleStrong};">
  ${trs.join('\n')}
</table>`
}

function section(label: string, rows: Row[], locale: 'en' | 'es'): string {
  return `<div style="margin:0 0 8px;">${emailMonoLabel(label)}</div>\n${linkList(rows, locale)}`
}

function textList(label: string, rows: Row[], locale: 'en' | 'es'): string {
  return [label, '', ...rows.map((r) => `    ${r.label}: ${r.href(locale)}`)].join('\n')
}

/** `{% if mcp %}a{% else %}b{% endif %}`, decided per send rather than per template. */
function branch(mcp: string, web: string): string {
  return `{% if ${LIQUID_IS_MCP} %}${mcp}{% else %}${web}{% endif %}`
}

function render(locale: 'en' | 'es'): { html: string; text: string } {
  const copy = COPY[locale]
  const n = (i: number, label: string) => `${i}. ${label}`

  // Someone who arrived through their AI gets only the accounts list: handing
  // them "connect your AI" is telling them to do the thing that put them here.
  const html = [
    emailText(copy.greeting),
    branch(emailText(copy.introMcp), emailText(copy.intro)),
    branch(
      section(copy.accountsLabel, PLATFORMS, locale),
      section(n(1, copy.accountsLabel), PLATFORMS, locale)
    ),
    `{% unless ${LIQUID_IS_MCP} %}`,
    section(n(2, copy.aiLabel), CLIENTS, locale),
    '{% endunless %}',
    emailText(copy.outro),
    emailText(copy.reply, { last: true }),
    emailSignature(locale),
  ].join('\n')

  const text = [
    copy.greeting,
    '',
    branch(copy.introMcp, copy.intro),
    '',
    branch(
      textList(copy.accountsLabel, PLATFORMS, locale),
      textList(n(1, copy.accountsLabel), PLATFORMS, locale)
    ),
    '',
    `{% unless ${LIQUID_IS_MCP} %}`,
    textList(n(2, copy.aiLabel), CLIENTS, locale),
    '',
    '{% endunless %}',
    copy.outro,
    '',
    copy.reply,
    '',
    emailSignatureText(locale),
  ].join('\n')

  return { html: lifecycleHtml(copy.preheader, html), text }
}

export const welcomeEn: LifecycleEmail = {
  key: 'welcome-en',
  name: 'Welcome — English',
  target: {
    kind: 'hog_flow_action',
    id: '01a0615a-3b84-0000-4916-0eb0237696c0',
    actionId: 'email_en',
    libraryTemplateId: '01a06146-c51c-0000-b0ca-7af047b5a713',
  },
  subject: COPY.en.subject,
  preheader: COPY.en.preheader,
  ...render('en'),
}

export const welcomeEs: LifecycleEmail = {
  key: 'welcome-es',
  name: 'Welcome — Español',
  target: {
    kind: 'hog_flow_action',
    id: '01a0615a-3b84-0000-4916-0eb0237696c0',
    actionId: 'email_es',
    libraryTemplateId: '01a06146-e12e-0000-7e97-2608cf0e9fd2',
  },
  subject: COPY.es.subject,
  preheader: COPY.es.preheader,
  ...render('es'),
}
