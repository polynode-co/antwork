/**
 * The pieces a `system` notice (antwork.pen "Email v2 · B · …") has beyond the
 * shell's own: a cream panel headed by a mono line and a status tag, and the
 * button with a text link beside it.
 *
 * Nothing here escapes: callers pass Liquid (whose quotes an escape would
 * break) and copy written in this repo, never user text. An `href` that goes
 * through {@link emailButton} is escaped there, so it must hold no quoted Liquid.
 */
import { emailButton, emailMonoLabel, emailPanel, escapeHtml } from '../../email-layout'
import { surfaceColors } from '../../colors'

const { ink, inkSoft, rule, danger } = surfaceColors

const SANS =
  "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
const MONO = "ui-monospace, SFMono-Regular, 'JetBrains Mono', Menlo, Consolas, 'Courier New', monospace"

/** Flame, the link colour every lifecycle email already uses. */
export const LINK_COLOR = '#C2410C'

export type TagTone = 'danger' | 'flame' | 'ok' | 'neutral'

const TAG_TONES: Record<TagTone, { bg: string; fg: string }> = {
  danger: { bg: '#FDECEC', fg: danger },
  flame: { bg: '#FDEEE3', fg: LINK_COLOR },
  ok: { bg: '#E8F5EC', fg: '#1E7A3E' },
  neutral: { bg: '#FFFFFF', fg: ink },
}

/** An inline link in body copy. */
export function textLink(href: string, label: string): string {
  return `<a href="${escapeHtml(href)}" style="color:${LINK_COLOR};font-weight:600;text-decoration:none;">${label}</a>`
}

/** The small tinted status chip ("connection expired", "approved"). */
export function emailTag(text: string, tone: TagTone = 'danger'): string {
  const { bg, fg } = TAG_TONES[tone]
  const border = tone === 'neutral' ? `border:1px solid ${rule};` : ''
  return `<span style="display:inline-block;padding:2px 7px;${border}background-color:${bg};font-family:${MONO};font-size:11px;line-height:1.5;color:${fg};">${text}</span>`
}

/** A path through someone else's app ("Settings › Account type and tools › …"), as chips. */
export function emailSteps(steps: readonly string[]): string {
  return `<p style="margin:0 0 10px;font-family:${SANS};font-size:13px;line-height:2;color:${inkSoft};">${steps
    .map((step) => emailTag(step, 'neutral'))
    .join(' &rsaquo; ')}</p>`
}

/** Numbered steps inside a panel: an ink disc with the number, then the step. */
export function emailNumbered(items: readonly string[]): string {
  const rows = items.map(
    (item, i) => `<tr>
    <td width="30" valign="top" style="padding:${i ? '8px' : '0'} 0 0;"><span style="display:inline-block;width:20px;height:20px;border-radius:10px;background-color:${ink};font-family:${SANS};font-size:11px;font-weight:700;line-height:20px;text-align:center;color:#FFFFFF;">${i + 1}</span></td>
    <td valign="top" style="padding:${i ? '8px' : '0'} 0 0;font-family:${SANS};font-size:14px;line-height:1.5;color:${inkSoft};">${item}</td>
  </tr>`
  )
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
  ${rows.join('\n')}
</table>`
}

/**
 * The panel under the lead: a mono head line ("Brandwave · Threads"), a tag on
 * the same line, then whatever the email knows about the thing it is about.
 */
export function noticePanel({ head, tag, body = '' }: { head: string; tag?: string; body?: string }): string {
  const headRow = `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0${body ? ' 0 10px' : ''};">
  <tr>
    <td valign="middle">${emailMonoLabel(head)}</td>
    ${tag ? `<td valign="middle" align="right">${tag}</td>` : ''}
  </tr>
</table>`
  return emailPanel(`${headRow}${body}`)
}

/** Copy inside a panel: body size one step down, no bottom margin on the last. */
export function panelText(html: string, opts: { last?: boolean } = {}): string {
  return `<p style="margin:0 0 ${opts.last ? '0' : '10px'};font-family:${SANS};font-size:14px;line-height:1.6;color:${inkSoft};">${html}</p>`
}

/**
 * The primary button, with an optional text link beside it ("Open your posts →").
 *
 * Both cells are `valign="middle"`, and the link cell is padded on the `<td>`
 * by the button table's own margins (8px above, 24px below), so the link's
 * box is the button's box and its line sits on the button's label. The offset
 * used to be `padding-top` on a `<p>`, which some clients drop, and the link
 * rose to the button's top edge.
 */
export function emailActions(button: { href: string; label: string }, link?: { href: string; label: string }): string {
  const primary = emailButton(button.href, button.label)
  if (!link) return primary
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0">
  <tr>
    <td valign="middle" style="padding-right:12px;">${primary}</td>
    <td valign="middle" style="padding:8px 0 24px 8px;font-family:${SANS};font-size:13px;line-height:1.4;">${textLink(link.href, `${link.label} &rarr;`)}</td>
  </tr>
</table>`
}

/** The plain-text twin of {@link emailActions}. */
export function emailActionsText(button: { href: string; label: string }, link?: { href: string; label: string }): string {
  return [`${button.label}: ${button.href}`, ...(link ? [`${link.label}: ${link.href}`] : [])].join('\n')
}
