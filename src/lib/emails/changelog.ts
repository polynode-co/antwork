import { surfaceColors } from '../colors'
import { emailButton, emailSignature, emailSignatureText, emailText, escapeHtml } from '../email-layout'
import { parseInline, plainInline, type ChangelogEntry, type ChangelogItem } from '../changelog-shared'
import { LIQUID_UNSUBSCRIBE_URL, lifecycleHtml, liquidGreeting, withUtm } from './lifecycle/shell'

/**
 * The monthly "what's new" email, rendered from the changelog files.
 *
 * One email for every user, about the few changes worth their attention: the
 * items marked `featured` in the month's entries, each with its picture as
 * proof. Everything else stays on the changelog page, one button away.
 * Getting someone set up is the lifecycle workflows' job, not this email's
 * (an earlier version split it into four activation segments; dropped
 * 2026-10-26).
 *
 * Sent as a PostHog broadcast, which is why it renders through `lifecycleHtml`
 * (the year in the footer is Liquid, evaluated per send) and greets with
 * `liquidGreeting`. PostHog handles the unsubscribe link and the list; this
 * only produces the message. `npm run changelog:email` writes it to `.tmp/`.
 */

const SITE = 'https://antwork.io'

/** More than this and it stops being "the important ones". */
export const MAX_FEATURED = 5

export interface ChangelogEmail {
  subject: string
  preheader: string
  html: string
  text: string
}

const COPY = {
  en: {
    subject: (names: string) => `New in Antwork: ${names}`,
    preheader: (month: string) => `What shipped in ${month}, with a look at each.`,
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    intro: (month: string) => `Here is what is new in Antwork this ${month}.`,
    and: 'and',
    more: 'more',
    button: 'See everything that changed',
    unsubscribe: 'Unsubscribe',
    outro: 'If something here is not working the way it says, hit reply. I read every reply myself.',
    page: '/changelog',
  },
  es: {
    subject: (names: string) => `Novedades de Antwork: ${names}`,
    preheader: (month: string) => `Lo que ha llegado en ${month}, con un vistazo a cada cosa.`,
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    intro: (month: string) => `Esto es lo nuevo en Antwork este ${month}.`,
    and: 'y',
    more: 'más',
    button: 'Ver todas las novedades',
    unsubscribe: 'Darse de baja',
    outro: 'Si algo de esto no funciona como dice, responde a este correo. Leo todas las respuestas.',
    page: '/es/changelog',
  },
}

type Locale = keyof typeof COPY

/** "October" / "octubre": the email is always about one month of one year. */
function monthName(month: string, locale: Locale): string {
  return new Date(`${month}-15T12:00:00Z`).toLocaleDateString(locale === 'es' ? 'es-ES' : 'en-US', {
    month: 'long',
    timeZone: 'UTC',
  })
}

/**
 * The subject names every feature up to three; past that, the first two and
 * "and more", so the line still fits an inbox preview.
 */
function listOf(all: string[], locale: Locale): string {
  const names = all.length > 3 ? [...all.slice(0, 2), COPY[locale].more] : all
  if (names.length < 2) return names.join('')
  const last = names[names.length - 1]
  // Spanish "y" becomes "e" before an /i/ sound: "agentes de IA e invitaciones".
  const and = locale === 'es' && /^h?i(?!e)/i.test(last) ? 'e' : COPY[locale].and
  return `${names.slice(0, -1).join(', ')} ${and} ${last}`
}

function absolute(href: string, campaign: string): string {
  const url = href.startsWith('/') ? `${SITE}${href}` : href
  return url.startsWith(SITE) ? withUtm(url, { campaign, content: 'item' }) : url
}

/**
 * An item's picture, full width under its line. Linked to the changelog page,
 * where a `video` plays; the inbox only ever gets the still or the GIF.
 */
function mediaHtml(item: ChangelogItem, href: string): string {
  if (!item.media) return ''
  const { image, alt } = item.media
  return (
    `<a href="${escapeHtml(href)}" style="display:block;margin:-6px 0 22px;text-decoration:none;">` +
    `<img src="${escapeHtml(`${SITE}${image}`)}" alt="${escapeHtml(alt)}" width="576" ` +
    `style="display:block;width:100%;max-width:576px;height:auto;border:1px solid ${surfaceColors.rule};" /></a>`
  )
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
 * A featured item's title: the one thing a skimming reader should catch, so a
 * real heading in ink rather than the grey mono caption. The name is written
 * for the middle of the subject line ("more AI agents"), so it is capitalised
 * here.
 */
function featureHeading(name: string): string {
  const title = name.charAt(0).toLocaleUpperCase() + name.slice(1)
  return (
    `<h2 style="margin:32px 0 8px;font-family:Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;` +
    `font-size:19px;line-height:1.3;font-weight:700;letter-spacing:-0.01em;color:${surfaceColors.ink};">` +
    `<span style="color:${surfaceColors.flame};">&#9632;</span>&nbsp; ${escapeHtml(title)}</h2>`
  )
}

/**
 * The month's featured items: those with a `featuredOrder` first, by it, then
 * the rest newest entry first, in file order within an entry.
 */
export function featuredItems(entries: ChangelogEntry[]): Array<ChangelogItem & { featured: string }> {
  const featured = entries.flatMap((e) => e.items).filter((i): i is ChangelogItem & { featured: string } => Boolean(i.featured))
  const rank = (i: ChangelogItem) => i.featuredOrder ?? Number.POSITIVE_INFINITY
  return featured.map((item, index) => ({ item, index })).sort((a, b) => rank(a.item) - rank(b.item) || a.index - b.index).map((x) => x.item)
}

/**
 * Render the email for one month's entries (`YYYY-MM`).
 *
 * Throws on a month with nothing featured, or with too much, rather than
 * producing an email nobody should send.
 */
export function renderChangelogEmail(entries: ChangelogEntry[], month: string, locale: string = 'en'): ChangelogEmail {
  const lang: Locale = locale === 'es' ? 'es' : 'en'
  const copy = COPY[lang]
  const featured = featuredItems(entries)
  if (featured.length === 0) throw new Error(`No featured changelog items for ${month}`)
  if (featured.length > MAX_FEATURED) throw new Error(`${featured.length} featured items for ${month}; feature at most ${MAX_FEATURED}`)

  const campaign = `changelog-${month}`
  const name = monthName(month, lang)
  const pageUrl = withUtm(`${SITE}${copy.page}`, { campaign, content: 'button' })
  const mediaUrl = withUtm(`${SITE}${copy.page}`, { campaign, content: 'media' })
  const preheader = copy.preheader(name)

  const notices = entries.map((e) => e.notice).filter((n): n is string => Boolean(n))
  const noticeHtml = notices.map((n) => emailText(inlineHtml(n, campaign))).join('')

  const features = featured
    .map(
      (i) =>
        featureHeading(i.featured) +
        emailText(inlineHtml(i.text, campaign)) +
        mediaHtml(i, mediaUrl)
    )
    .join('')

  const html = lifecycleHtml(
    preheader,
    [
      emailText(copy.greeting),
      emailText(escapeHtml(copy.intro(name))),
      features,
      noticeHtml,
      emailButton(pageUrl, copy.button),
      emailText(copy.outro, { last: true }),
      emailSignature(lang),
    ].join(''),
    { unsubscribeLabel: copy.unsubscribe }
  )

  const text = [
    copy.greeting,
    '',
    copy.intro(name),
    ...featured.flatMap((i) => ['', i.featured.toUpperCase(), plainInline(i.text, (h) => absolute(h, campaign))]),
    ...notices.flatMap((n) => ['', plainInline(n, (h) => absolute(h, campaign))]),
    '',
    `${copy.button}: ${pageUrl}`,
    '',
    copy.outro,
    '',
    emailSignatureText(lang),
    '',
    `${copy.unsubscribe}: ${LIQUID_UNSUBSCRIBE_URL}`,
  ].join('\n')

  return { subject: copy.subject(listOf(featured.map((i) => i.featured), lang)), preheader, html, text }
}
