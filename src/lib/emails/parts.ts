import { surfaceColors } from '../colors'
import { emailMonoLabel, escapeHtml } from '../email-layout'

/**
 * Blocks the v2 designs (antwork.pen, "Email v2 · B|C", 2026-11-12) set data
 * in, beyond what `email-layout` has: stat figures, marked rows, number rows,
 * stacked blocks, a tinted box, and a button with a quiet line under it.
 *
 * Same rules as the shell: tables for layout, inline styles, no web fonts, and
 * one column at every width. Blocks that used to sit side by side ("two
 * columns", "a link beside the button") now stack, because a phone gave each
 * half about 130px and set one word per line (Iker, 2026-12-15).
 * Every block is self-contained, so a Liquid `{% if %}` can drop any one of
 * them without leaving a half-open table behind.
 */

const { ink, inkSoft, inkMuted, rule, flame, danger } = surfaceColors

const SANS = "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"

/** The design's success green, for "kept" ticks. */
const OK = '#2E7D4F'

/** A mono caption inside a panel or box ("WHAT CHANGES ON FREE"). */
export function emailSectionLabel(text: string, color: string = ink): string {
  return `<div style="margin:0 0 8px;">${emailMonoLabel(text, color)}</div>`
}

/** A thin rule between two sections of one panel. */
export function emailDivider(): string {
  return `<div style="height:1px;line-height:1px;font-size:0;background-color:${rule};margin:16px 0;">&nbsp;</div>`
}

/**
 * Big numbers with a word or two under each ("14 posts"), side by side with
 * no box around them: the figure is the data, and a cell per figure took a
 * phone's width to say one number. Keep labels to a word or two. `value` may
 * be Liquid.
 */
export function emailStats(cells: Array<{ value: string; label: string }>): string {
  const width = Math.floor(100 / cells.length)
  const tds = cells
    .map(
      (c) =>
        `<td width="${width}%" valign="top" style="padding:0 12px 0 0;">` +
        `<div style="font-family:${SANS};font-size:24px;line-height:1.2;font-weight:700;color:${ink};">${c.value}</div>` +
        `<div style="margin-top:2px;font-family:${SANS};font-size:13px;line-height:1.4;color:${inkSoft};">${c.label}</div>` +
        `</td>`
    )
    .join('')
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 20px;"><tr>${tds}</tr></table>`
}

/**
 * One row with a small mark in front: a consequence ("Your 2 newest accounts
 * are paused"), a kept or deleted thing. `html` may carry its own `<strong>`.
 */
export function emailItem(html: string, opts: { mark?: string; color?: string } = {}): string {
  const mark = opts.mark ?? '&#9679;'
  const color = opts.color ?? flame
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 10px;"><tr>` +
    `<td width="22" valign="top" style="width:22px;padding-top:1px;font-family:${SANS};font-size:12px;line-height:1.55;color:${color};">${mark}</td>` +
    `<td valign="top" style="font-family:${SANS};font-size:13.5px;line-height:1.55;color:${inkSoft};">${html}</td>` +
    `</tr></table>`
}

/** A tick (kept, done) or a cross (deleted for good). */
export const emailCheck = (html: string) => emailItem(html, { mark: '&#10003;', color: OK })
export const emailCross = (html: string) => emailItem(html, { mark: '&#10005;', color: danger })

/** A big number, then its title and a line under it ("3 · accounts pause"). */
export function emailNumberRow(number: string, title: string, desc: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 14px;"><tr>` +
    `<td width="56" valign="top" style="width:56px;font-family:${SANS};font-size:28px;line-height:1.1;font-weight:700;color:${danger};">${number}</td>` +
    `<td valign="top" style="font-family:${SANS};font-size:13.5px;line-height:1.55;color:${inkSoft};">` +
    `<div style="font-size:14px;font-weight:600;color:${ink};margin-bottom:2px;">${title}</div>${desc}</td>` +
    `</tr></table>`
}

/** Two blocks, one above the other, full width each. Never side by side: see the file header. */
export function emailColumns(first: string, second: string): string {
  return emailCells([first, second], { gap: 12 }) + `<div style="height:24px;line-height:24px;font-size:0;">&nbsp;</div>`
}

/** Short blocks one under the other ("Approve · Request changes · No login"). */
export function emailCells(cells: string[], { gap = 12 }: { gap?: number } = {}): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">` +
    cells.map((c, i) => `<tr><td valign="top" style="padding:${i ? gap : 0}px 0 0;">${c}</td></tr>`).join('') +
    `</table>`
}

/**
 * A box in a tint of its own: Pro's additions (peach), a monthly notice
 * (yellow), a warning (red). `emailPanel` is the cream one.
 */
export function emailBox(innerHtml: string, opts: { bg: string; border: string; margin?: string; color?: string }): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:${opts.margin ?? '0 0 24px'};"><tr>` +
    `<td bgcolor="${opts.bg}" style="background-color:${opts.bg};border:1px solid ${opts.border};border-radius:8px;padding:14px 16px;font-family:${SANS};font-size:13px;line-height:1.55;color:${opts.color ?? inkSoft};">${innerHtml}</td>` +
    `</tr></table>`
}

/** The tints the designs use for `emailBox`. */
export const BOX = {
  white: { bg: '#FFFFFF', border: rule },
  peach: { bg: '#FFF1EA', border: '#F6D5C4' },
  yellow: { bg: '#FFF8DB', border: '#F0E2A6', color: '#6B5A16' },
  red: { bg: '#FCEBEB', border: '#F3C9C9', color: '#9B2C2C' },
} as const

/**
 * The secondary option as a quiet text link (under a button, via
 * {@link emailButtonWith}). Grey and underlined, not flame: the button is the
 * one thing in the email that should pull the eye.
 */
export function emailArrowLink(href: string, label: string): string {
  return `<a href="${escapeHtml(href)}" style="font-family:${SANS};font-size:14px;color:${inkSoft};text-decoration:underline;">${label}</a>`
}

/**
 * A button (from `emailButton`) with a short line under it, centred: a quiet
 * second option ("or $180 a year") or a reassurance ("Happy on Free? Do
 * nothing."). It sat beside the button until 2026-12-15, where on a phone it
 * squeezed the button to a third of the width and competed with it.
 */
export function emailButtonWith(button: string, beside: string): string {
  return `${button}\n<p style="margin:-4px 0 24px;text-align:center;font-family:${SANS};font-size:14px;line-height:1.5;color:${inkMuted};">${beside}</p>`
}

/** A small line under the button ("This invitation expires in 7 days…"). */
export function emailSmall(html: string): string {
  return `<p style="margin:0;font-family:${SANS};font-size:12.5px;line-height:1.6;color:${inkMuted};">${html}</p>`
}

/**
 * A `label  value` table (workspace invite, deletion summary): mono caption on
 * the left, value on the right, hairline between rows.
 */
export function emailFacts(rows: Array<[string, string]>): string {
  return rows
    .map(
      ([label, value], i) =>
        `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"${i ? ` style="border-top:1px solid ${rule};"` : ''}><tr>` +
        `<td width="34%" valign="top" style="width:34%;padding:9px 0;">${emailMonoLabel(label)}</td>` +
        `<td valign="top" style="padding:8px 0;font-family:${SANS};font-size:13.5px;line-height:1.5;color:${ink};word-break:break-word;">${value}</td>` +
        `</tr></table>`
    )
    .join('')
}
