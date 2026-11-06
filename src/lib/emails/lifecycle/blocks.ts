/**
 * The blocks every lifecycle email is built from, beyond the shell's own.
 *
 * Each email has one job, and these are the two shapes that job takes: a list
 * of direct links (a platform row opens that platform's OAuth screen, a client
 * row opens its setup page), or prompts the reader pastes into their AI as-is.
 * Advice about the product is neither, which is why there is no block for it.
 */
import { emailCode, emailMonoLabel, escapeHtml } from '../../email-layout'
import { surfaceColors } from '../../colors'
import { CONNECT_PARAM, type ConnectPlatform } from '../../connections/connect-intent'
import { withUtm } from './shell'

const { ink, inkSoft, rule, ruleStrong } = surfaceColors

const SANS =
  "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"

export type Locale = 'en' | 'es'

/**
 * One wording for a count of 1 and another for the rest, decided per send:
 * "1 account connected", never "1 accounts". `n` is the Liquid expression
 * (`event.properties.accounts`); `one` and `many` may contain Liquid.
 */
export const plural = (n: string, one: string, many: string): string =>
  `{% if ${n} == 1 %}${one}{% else %}${many}{% endif %}`

export interface LinkRow {
  label: string
  logo: string
  href: (locale: Locale, campaign: string) => string
  /** For a logo that is not square. */
  height?: number
}

/**
 * `/login` passes a signed-in reader straight on to `returnUrl` (and signs
 * anyone else in first), `/home` forwards `?connect=`, and Connections starts
 * the connect itself. See `connections/connect-intent.ts`.
 */
function platformRow(slug: ConnectPlatform, label: string): LinkRow {
  return {
    label,
    logo: `/email/platforms/${slug}.png`,
    href: (locale, campaign) => {
      const login = locale === 'es' ? 'https://antwork.io/es/login' : 'https://antwork.io/login'
      const returnUrl = encodeURIComponent(`/home?${CONNECT_PARAM}=${slug}`)
      return withUtm(`${login}?returnUrl=${returnUrl}`, { campaign, content: `connect-${slug}` })
    },
  }
}

export const PLATFORM_ROWS: LinkRow[] = [
  platformRow('linkedin', 'LinkedIn'),
  platformRow('x', 'X'),
  platformRow('instagram', 'Instagram'),
  platformRow('facebook', 'Facebook'),
  platformRow('threads', 'Threads'),
  platformRow('tiktok', 'TikTok'),
  platformRow('youtube', 'YouTube'),
  platformRow('pinterest', 'Pinterest'),
  platformRow('bluesky', 'Bluesky'),
  platformRow('discord', 'Discord'),
  platformRow('mastodon', 'Mastodon'),
  platformRow('telegram', 'Telegram'),
  platformRow('google_business', 'Google Business Profile'),
  platformRow('slack', 'Slack'),
]

/**
 * `PLATFORM_ROWS` with Instagram on top. A copy, so the welcome email keeps the shared order.
 */
export const INSTAGRAM_FIRST_ROWS: LinkRow[] = [
  ...PLATFORM_ROWS.filter((row) => row.label === 'Instagram'),
  ...PLATFORM_ROWS.filter((row) => row.label !== 'Instagram'),
]

/** The client's `/automate/<slug>` setup page; `utm_content` says which one people pick. */
function clientRow(slug: string, label: string, logo: string, height?: number): LinkRow {
  return {
    label,
    logo,
    height,
    href: (locale, campaign) =>
      withUtm(`https://antwork.io${locale === 'es' ? '/es' : ''}/automate/${slug}`, {
        campaign,
        content: slug,
      }),
  }
}

/** Logos are the install picker's, as PNGs: Gmail and Outlook drop SVG. */
export const CLIENT_ROWS: LinkRow[] = [
  clientRow('claude-code', 'Claude Code', '/claude-code-bot-icon.png', 16),
  clientRow('claude-desktop', 'Claude Desktop', '/claude-logo.png'),
  clientRow('chatgpt', 'ChatGPT', '/mcp-clients/chatgpt-logo.png'),
  clientRow('codex', 'Codex', '/mcp-clients/codex-logo.png'),
  clientRow('cursor', 'Cursor', '/cursor-logo.png'),
  clientRow('vscode', 'VS Code', '/vscode-logo.png'),
  clientRow('gemini-cli', 'Gemini CLI', '/mcp-clients/gemini-logo.png'),
  clientRow('openclaw', 'OpenClaw', '/openclaw-logo.png'),
]

/**
 * `large` is for a list read on a phone, where the list is the whole email:
 * rows about 52px tall instead of 40, over the 44pt touch target.
 */
export type LinkListSize = 'default' | 'large'

const LIST_METRICS: Record<LinkListSize, { pad: number; logo: number; font: number; gutter: number }> = {
  default: { pad: 10, logo: 20, font: 14, gutter: 32 },
  large: { pad: 14, logo: 24, font: 16, gutter: 40 },
}

/** One row per item: logo, name, arrow, the whole row a link. */
function linkList(rows: LinkRow[], locale: Locale, campaign: string, size: LinkListSize): string {
  const m = LIST_METRICS[size]
  const trs = rows.map((row, index) => {
    const href = escapeHtml(row.href(locale, campaign))
    const border = index === rows.length - 1 ? '' : `border-bottom:1px solid ${rule};`
    const cell = `padding:${m.pad}px 0;${border}`
    const w = m.logo
    const h = Math.round(((row.height ?? 20) * m.logo) / 20)
    return `<tr>
    <td width="${m.gutter}" valign="middle" style="${cell}"><a href="${href}" style="text-decoration:none;"><img src="https://antwork.io${row.logo}" alt="" width="${w}" height="${h}" style="display:block;width:${w}px;height:${h}px;border:0;" /></a></td>
    <td valign="middle" style="${cell}"><a href="${href}" style="${size === 'large' ? 'display:block;' : ''}font-family:${SANS};font-size:${m.font}px;font-weight:500;color:${ink};text-decoration:none;">${row.label}</a></td>
    <td width="20" align="right" valign="middle" style="${cell}"><a href="${href}" style="font-family:${SANS};font-size:${m.font}px;color:${inkSoft};text-decoration:none;">&rarr;</a></td>
  </tr>`
  })
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 24px;border-top:1px solid ${ruleStrong};border-bottom:1px solid ${ruleStrong};">
  ${trs.join('\n')}
</table>`
}

function label(text: string): string {
  return `<div style="margin:0 0 8px;">${emailMonoLabel(text)}</div>`
}

/** A mono label over a link list. */
export function linkSection(
  heading: string,
  rows: LinkRow[],
  locale: Locale,
  campaign: string,
  { size = 'default' }: { size?: LinkListSize } = {}
): string {
  return `${label(heading)}\n${linkList(rows, locale, campaign, size)}`
}

export function linkSectionText(
  heading: string,
  rows: LinkRow[],
  locale: Locale,
  campaign: string
): string {
  return [heading, '', ...rows.map((r) => `    ${r.label}: ${r.href(locale, campaign)}`)].join('\n')
}

/** Prompts to paste into the AI, one block each so each copies on its own. */
export function promptSection(heading: string, prompts: readonly string[]): string {
  return `${label(heading)}\n${prompts.map((p) => emailCode(escapeHtml(p))).join('\n')}`
}

export function promptSectionText(heading: string, prompts: readonly string[]): string {
  return [heading, '', ...prompts.map((p) => `    ${p}`)].join('\n')
}
