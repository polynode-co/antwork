import { surfaceColors } from '../colors'
import { emailButton, emailMonoLabel, emailSignature, emailText, escapeHtml } from '../email-layout'
import {
  CHANGE_TYPES,
  parseInline,
  plainInline,
  type ChangeType,
  type ChangelogEntry,
} from '../changelog-shared'
import { lifecycleHtml, liquidFirstName, withUtm } from './lifecycle/shell'

/**
 * The monthly "what changed" email, rendered from the changelog files.
 *
 * It is a digest, not one email per entry: a month's items are regrouped into
 * New / Improved / Fixed so the reader gets three short lists instead of five
 * dated sections. The page keeps the per-entry detail and the button goes to it.
 *
 * Sent as a PostHog broadcast, which is why it renders through `lifecycleHtml`
 * (the year in the footer is Liquid, evaluated per send) and greets with
 * `liquidFirstName`. PostHog handles the unsubscribe link and the list; this
 * only produces the message. `npm run changelog:email` writes it to `.tmp/`.
 */

const SITE = 'https://antwork.io'

export interface ChangelogEmail {
  subject: string
  preheader: string
  html: string
  text: string
}

const COPY = {
  en: {
    subject: (month: string) => `What's new in Antwork: ${month}`,
    greeting: liquidFirstName('there'),
    intro: (n: number) =>
      n === 1 ? 'Here is what changed in Antwork this month.' : `Here are the ${n} things that changed in Antwork this month.`,
    types: { new: 'New', improved: 'Improved', fixed: 'Fixed' } satisfies Record<ChangeType, string>,
    button: 'See the full changelog',
    outro: 'If something here is not working the way it says, hit reply. I read every reply myself.',
    page: '/changelog',
  },
  es: {
    subject: (month: string) => `Novedades de Antwork: ${month}`,
    greeting: liquidFirstName('amigo'),
    intro: (n: number) =>
      n === 1 ? 'Esto es lo que ha cambiado en Antwork este mes.' : `Estas son las ${n} cosas que han cambiado en Antwork este mes.`,
    types: { new: 'Nuevo', improved: 'Mejorado', fixed: 'Corregido' } satisfies Record<ChangeType, string>,
    button: 'Ver todas las novedades',
    outro: 'Si algo de esto no funciona como dice, responde a este correo. Leo todas las respuestas.',
    page: '/es/changelog',
  },
}

type Locale = keyof typeof COPY

function monthLabel(month: string, locale: Locale): string {
  const label = new Date(`${month}-15T12:00:00Z`).toLocaleDateString(locale === 'es' ? 'es-ES' : 'en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
  // As the locale writes it: "September 2026", "septiembre de 2026". Spanish
  // does not capitalise month names, and the label only ever follows a colon.
  return label
}

function absolute(href: string, campaign: string): string {
  const url = href.startsWith('/') ? `${SITE}${href}` : href
  return url.startsWith(SITE) ? withUtm(url, { campaign, content: 'item' }) : url
}

function inlineHtml(text: string, campaign: string): string {
  return parseInline(text)
    .map((s) => {
      if (s.kind === 'bold') return `<strong style="font-weight:600;color:${surfaceColors.ink};">${escapeHtml(s.value)}</strong>`
      if (s.kind === 'code') return `<code style="font-family:monospace;font-size:13px;">${escapeHtml(s.value)}</code>`
      if (s.kind === 'link') {
        return `<a href="${escapeHtml(absolute(s.href, campaign))}" style="color:${surfaceColors.ink};text-decoration:underline;">${escapeHtml(s.value)}</a>`
      }
      return escapeHtml(s.value)
    })
    .join('')
}

/**
 * Render the email for one month's entries (`YYYY-MM`).
 *
 * Throws on an empty month rather than producing an email that says nothing
 * changed. Nobody should send that, and a renderer that returns it makes it
 * one paste away.
 */
export function renderChangelogEmail(entries: ChangelogEntry[], month: string, locale: string = 'en'): ChangelogEmail {
  if (entries.length === 0) throw new Error(`No changelog entries for ${month}`)
  const lang: Locale = locale === 'es' ? 'es' : 'en'
  const copy = COPY[lang]
  const campaign = `changelog-${month}`
  const label = monthLabel(month, lang)
  // Oldest first inside each group, so the list reads in the order it shipped.
  const items = [...entries].reverse().flatMap((e) => e.items)
  const pageUrl = withUtm(`${SITE}${copy.page}`, { campaign, content: 'button' })
  const preheader = entries[0].summary

  const sections = CHANGE_TYPES.map((type) => {
    const group = items.filter((i) => i.type === type)
    if (group.length === 0) return ''
    const rows = group
      .map((i) => emailText(`<span style="color:${surfaceColors.flame};">&#9632;</span>&nbsp; ${inlineHtml(i.text, campaign)}`))
      .join('')
    return `<div style="margin:28px 0 12px;">${emailMonoLabel(copy.types[type])}</div>${rows}`
  }).join('')

  const html = lifecycleHtml(
    preheader,
    [
      emailText(`${lang === 'es' ? 'Hola' : 'Hi'} ${copy.greeting},`),
      emailText(copy.intro(items.length)),
      sections,
      emailButton(pageUrl, copy.button),
      emailText(copy.outro, { last: true }),
      emailSignature(),
    ].join('')
  )

  const text = [
    `${lang === 'es' ? 'Hola' : 'Hi'} ${copy.greeting},`,
    '',
    copy.intro(items.length),
    ...CHANGE_TYPES.flatMap((type) => {
      const group = items.filter((i) => i.type === type)
      if (group.length === 0) return []
      return ['', copy.types[type].toUpperCase(), ...group.map((i) => `- ${plainInline(i.text, (h) => absolute(h, campaign))}`)]
    }),
    '',
    `${copy.button}: ${pageUrl}`,
    '',
    copy.outro,
    '',
    'Iker',
  ].join('\n')

  return { subject: copy.subject(label), preheader, html, text }
}
