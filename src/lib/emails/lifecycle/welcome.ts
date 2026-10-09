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
import {
  emailButton,
  emailCode,
  emailMonoLabel,
  emailPanel,
  emailSignature,
  emailSignatureText,
  emailText,
  escapeHtml,
} from '../../email-layout'
import { surfaceColors } from '../../colors'
import { CONNECT_PARAM, type ConnectPlatform } from '../../connections/connect-intent'
import { shortSetupPromptLines } from '../../mcp-setup-prompt'
import { LIQUID_IS_MCP, liquidFirstName, lifecycleHtml, withUtm } from './shell'
import type { LifecycleEmail } from './types'

const { ink, inkSoft, rule, ruleStrong } = surfaceColors

const SANS =
  "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"

/**
 * The clients the email offers, each with the logo the install picker uses.
 * Logos are PNGs because Gmail and Outlook drop SVG. `href` defaults to the
 * client's `/automate/<slug>` page; Codex has none, so it goes to Connections,
 * whose install picker carries the Codex command.
 */
const CLIENTS: Array<{ slug: string; label: string; logo: string; height?: number; href?: 'home' }> = [
  { slug: 'claude-code', label: 'Claude Code', logo: '/claude-code-bot-icon.png', height: 16 },
  { slug: 'claude-desktop', label: 'Claude Desktop', logo: '/claude-logo.png' },
  { slug: 'chatgpt', label: 'ChatGPT', logo: '/mcp-clients/chatgpt-logo.png' },
  { slug: 'codex', label: 'Codex', logo: '/mcp-clients/codex-logo.png', href: 'home' },
  { slug: 'cursor', label: 'Cursor', logo: '/cursor-logo.png' },
  { slug: 'vscode', label: 'VS Code', logo: '/vscode-logo.png' },
  { slug: 'gemini-cli', label: 'Gemini CLI', logo: '/mcp-clients/gemini-logo.png' },
  { slug: 'openclaw', label: 'OpenClaw', logo: '/openclaw-logo.png' },
]

/**
 * Each links into that platform's OAuth screen: `/login` passes a signed-in
 * reader straight on to `returnUrl` (and signs anyone else in first), `/home`
 * forwards `?connect=`, and Connections starts the connect itself.
 */
const PLATFORMS: Array<{ slug: ConnectPlatform; label: string }> = [
  { slug: 'linkedin', label: 'LinkedIn' },
  { slug: 'x', label: 'X' },
  { slug: 'instagram', label: 'Instagram' },
  { slug: 'facebook', label: 'Facebook' },
  { slug: 'threads', label: 'Threads' },
  { slug: 'tiktok', label: 'TikTok' },
  { slug: 'youtube', label: 'YouTube' },
  { slug: 'pinterest', label: 'Pinterest' },
]

interface WelcomeCopy {
  subject: string
  preheader: string
  greeting: string
  intro: string
  /** What Antwork is, for someone who has not connected an AI client yet. */
  pitch: string
  /** The same, for someone who connected one on the way in. */
  pitchMcp: string
  stepsLabel: string
  steps: [string, string, string]
  /** Two steps, not three: the MCP-server step is the one they just did. */
  stepsMcp: [string, string]
  noCurve: string
  /** Primary action, per branch. Both land on `/home`, which opens Connections. */
  cta: string
  ctaMcp: string
  /** Over the platform grid under the button. */
  directLabel: string
  promptLabel: string
  /** Sits under the prompt block: what it is and where the long one lives. */
  promptNote: string
  connectLabel: string
  reply: string
}

const COPY: Record<'en' | 'es', WelcomeCopy> = {
  en: {
    subject: 'welcome to antwork',
    preheader:
      'Connect Antwork to your AI and it can publish, schedule and analyze your posts.',
    greeting: `Hey ${liquidFirstName('there')},`,
    intro: 'Thanks for signing up for Antwork.',
    pitch:
      'Antwork is an MCP server. You connect it to Claude, Cursor, ChatGPT, or any MCP client, and your AI gets the power to publish, schedule, and analyze posts across all your social platforms.',
    pitchMcp:
      'You connected Antwork to your AI on the way in, so the setup is already behind you. From here it can publish, schedule, and analyze posts across all your social platforms.',
    stepsLabel: "Here's how to get started",
    steps: [
      'Connect your social accounts',
      'Add Antwork as an MCP server in your AI tool',
      'Ask your AI to create and publish a post',
    ],
    stepsMcp: [
      'Connect your social accounts',
      'Ask your AI to create and publish a post',
    ],
    noCurve: 'That’s it. No learning curve.',
    cta: 'Connect your social accounts',
    ctaMcp: 'Connect a social account',
    directLabel: 'Or go straight to one',
    promptLabel: 'Paste this into your AI',
    promptNote:
      'That is step two in one paste. Your AI reads it, adds Antwork and walks you through the sign-in. The longer version, with a one-click copy, is on your connections page.',
    connectLabel: 'Connect your favorite AI',
    reply:
      'If you have questions or feedback, just reply to this email. I read every one.',
  },
  es: {
    subject: 'bienvenido a antwork',
    preheader:
      'Conecta Antwork a tu IA y podrá publicar, programar y analizar tus posts.',
    greeting: `Hey ${liquidFirstName('amigo')},`,
    intro: 'Gracias por registrarte en Antwork.',
    pitch:
      'Antwork es un servidor MCP. Lo conectas a Claude, Cursor, ChatGPT o cualquier cliente MCP, y tu IA obtiene el poder de publicar, programar y analizar posts en todas tus redes sociales.',
    pitchMcp:
      'Conectaste Antwork a tu IA al registrarte, así que la configuración ya está hecha. Desde aquí puede publicar, programar y analizar posts en todas tus redes sociales.',
    stepsLabel: 'Cómo empezar',
    steps: [
      'Conecta tus cuentas de redes sociales',
      'Añade Antwork como servidor MCP en tu herramienta de IA',
      'Pide a tu IA que cree y publique un post',
    ],
    stepsMcp: [
      'Conecta tus cuentas de redes sociales',
      'Pide a tu IA que cree y publique un post',
    ],
    noCurve: 'Eso es todo. Sin curva de aprendizaje.',
    cta: 'Conecta tus redes sociales',
    ctaMcp: 'Conecta una red social',
    directLabel: 'O ve directo a una',
    promptLabel: 'Pega esto en tu IA',
    promptNote:
      'Es el paso dos en un solo pegado. Tu IA lo lee, añade Antwork y te guía en el inicio de sesión. La versión larga, con copia en un clic, está en tu página de conexiones.',
    connectLabel: 'Conecta tu IA favorita',
    reply: 'Si tienes preguntas o feedback, solo responde a este email. Leo todos.',
  },
}

/** A numbered step: ordinal, then the instruction. */
function step(index: number, text: string, total: number): string {
  const last = index === total - 1
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 ${last ? '0' : '10px'};">
  <tr>
    <td width="24" valign="top" style="font-family:${SANS};font-size:13px;font-weight:600;color:${ink};">${index + 1}.</td>
    <td style="font-family:${SANS};font-size:14px;line-height:1.5;color:${inkSoft};">${text}</td>
  </tr>
</table>`
}

function stepsPanel(steps: readonly string[], label: string): string {
  return emailPanel(
    steps.map((text, index) => step(index, text, steps.length)).join(''),
    { label }
  )
}

/** One row per client: logo, then name, the whole row a link. */
function clientLinks(locale: 'en' | 'es'): string {
  const prefix =
    locale === 'es' ? 'https://antwork.io/es/automate' : 'https://antwork.io/automate'
  const rows = CLIENTS.map((client, index) => {
    // `utm_content` is the client slug, so this also answers which AI tool
    // people actually reach for — the one thing the list can tell us that a
    // single button could not.
    const href = escapeHtml(
      client.href === 'home'
        ? homeHref(client.slug)
        : withUtm(`${prefix}/${client.slug}`, { campaign: 'welcome', content: client.slug })
    )
    const border = index === CLIENTS.length - 1 ? '' : `border-bottom:1px solid ${rule};`
    const cell = `padding:10px 0;${border}`
    const h = client.height ?? 20
    return `<tr>
    <td width="32" valign="middle" style="${cell}"><a href="${href}" style="text-decoration:none;"><img src="https://antwork.io${client.logo}" alt="" width="20" height="${h}" style="display:block;width:20px;height:${h}px;border:0;" /></a></td>
    <td valign="middle" style="${cell}"><a href="${href}" style="font-family:${SANS};font-size:14px;font-weight:500;color:${ink};text-decoration:none;">${client.label}</a></td>
    <td width="20" align="right" valign="middle" style="${cell}"><a href="${href}" style="font-family:${SANS};font-size:14px;color:${inkSoft};text-decoration:none;">&rarr;</a></td>
  </tr>`
  }).join('\n')
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-top:1px solid ${ruleStrong};border-bottom:1px solid ${ruleStrong};">
  ${rows}
</table>`
}

function platformHref(locale: 'en' | 'es', slug: ConnectPlatform): string {
  const login = locale === 'es' ? 'https://antwork.io/es/login' : 'https://antwork.io/login'
  const returnUrl = encodeURIComponent(`/home?${CONNECT_PARAM}=${slug}`)
  return withUtm(`${login}?returnUrl=${returnUrl}`, { campaign: 'welcome', content: `connect-${slug}` })
}

/** The eight platforms, four to a row: logo over name, each cell a link. */
function platformGrid(locale: 'en' | 'es'): string {
  const cell = (p: (typeof PLATFORMS)[number]) => {
    const href = escapeHtml(platformHref(locale, p.slug))
    return `<td width="25%" align="center" valign="top" style="padding:10px 4px;">
      <a href="${href}" style="text-decoration:none;color:${ink};">
        <img src="https://antwork.io/email/platforms/${p.slug}.png" alt="" width="28" height="28" style="display:block;width:28px;height:28px;border:0;margin:0 auto 6px;" />
        <span style="font-family:${SANS};font-size:12px;font-weight:500;color:${ink};">${p.label}</span>
      </a>
    </td>`
  }
  const rows = [PLATFORMS.slice(0, 4), PLATFORMS.slice(4)]
    .map((row) => `<tr>${row.map(cell).join('')}</tr>`)
    .join('\n')
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 24px;border:1px solid ${rule};">
  ${rows}
</table>`
}

/**
 * Where both branches' buttons go. `/home` opens the workspace on Connections,
 * which is the one screen holding both remaining steps — the social grid and
 * the setup-prompt card — so neither branch needs its own destination.
 */
function homeHref(content: string): string {
  return withUtm('https://antwork.io/home', { campaign: 'welcome', content })
}

/**
 * The setup prompt, short enough for an email.
 *
 * `emailCode` is a single table cell, so the lines are joined with `<br />`
 * rather than newlines — a `\n` in HTML is whitespace and the four
 * instructions would render as one paragraph.
 */
function promptBlock(locale: 'en' | 'es'): string {
  return emailCode(shortSetupPromptLines(locale).map(escapeHtml).join('<br />'))
}

/** `{% if mcp %}a{% else %}b{% endif %}`, decided per send rather than per template. */
function branch(mcp: string, web: string): string {
  return `{% if ${LIQUID_IS_MCP} %}${mcp}{% else %}${web}{% endif %}`
}

function render(locale: 'en' | 'es'): { html: string; text: string } {
  const copy = COPY[locale]

  const html = [
    emailText(copy.greeting),
    emailText(copy.intro),
    branch(emailText(copy.pitchMcp), emailText(copy.pitch)),
    branch(
      stepsPanel(copy.stepsMcp, copy.stepsLabel),
      stepsPanel(copy.steps, copy.stepsLabel)
    ),
    emailText(copy.noCurve),
    // One button per branch, and the same one the rest of the lifecycle set
    // uses. This email had none: eight underlined client links were the only
    // thing to click, none of which is the step the reader is actually on.
    branch(
      emailButton(homeHref('connect-account'), copy.ctaMcp),
      emailButton(homeHref('connect-accounts'), copy.cta)
    ),
    `<div style="margin:0 0 8px;">${emailMonoLabel(copy.directLabel)}</div>`,
    platformGrid(locale),
    // Both only for someone who has not connected an AI yet. Handing an
    // MCP-first user a setup prompt, or a row of "connect your AI" links, is
    // telling them to do the thing that put them on this list.
    `{% unless ${LIQUID_IS_MCP} %}`,
    `<div style="margin:0 0 8px;">${emailMonoLabel(copy.promptLabel)}</div>`,
    promptBlock(locale),
    emailText(copy.promptNote),
    `<div style="margin:0 0 8px;">${emailMonoLabel(copy.connectLabel)}</div>`,
    clientLinks(locale),
    `<div style="height:24px;line-height:24px;font-size:0;">&nbsp;</div>`,
    '{% endunless %}',
    emailText(copy.reply, { last: true }),
    emailSignature(locale),
  ].join('\n')

  const text = [
    copy.greeting,
    '',
    copy.intro,
    '',
    branch(copy.pitchMcp, copy.pitch),
    '',
    copy.stepsLabel,
    '',
    branch(
      copy.stepsMcp.map((s, i) => `    ${i + 1}. ${s}`).join('\n'),
      copy.steps.map((s, i) => `    ${i + 1}. ${s}`).join('\n')
    ),
    '',
    copy.noCurve,
    '',
    branch(
      `${copy.ctaMcp}: ${homeHref('connect-account')}`,
      `${copy.cta}: ${homeHref('connect-accounts')}`
    ),
    '',
    copy.directLabel,
    '',
    PLATFORMS.map((p) => `    ${p.label}: ${platformHref(locale, p.slug)}`).join('\n'),
    '',
    `{% unless ${LIQUID_IS_MCP} %}`,
    copy.promptLabel,
    '',
    shortSetupPromptLines(locale)
      .map((line) => `    ${line}`)
      .join('\n'),
    '',
    copy.promptNote,
    '',
    '{% endunless %}',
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
