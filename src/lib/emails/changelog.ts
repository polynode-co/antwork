import { surfaceColors } from '../colors'
import { emailButton, emailMonoLabel, emailSignature, emailSignatureText, emailText, escapeHtml } from '../email-layout'
import { parseInline, plainInline, type ChangelogEntry, type ChangelogItem } from '../changelog-shared'
import { LIQUID_UNSUBSCRIBE_URL, lifecycleHtml, liquidGreeting, withUtm } from './lifecycle/shell'
import { BOX, emailBox, emailColumns, emailSectionLabel } from './parts'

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
 * Design: antwork.pen "Email v2 · B · What's new monthly" (2026-11-12). A
 * `system` email (band) that Iker still signs at the bottom: a masthead with
 * the month and the featured names, then one card per change, the first full
 * width and the rest two by two, each with its picture on top.
 *
 * The masthead is markup, because a drawn one has the month and the names in
 * it and this email goes out every month in two languages. A month that has a
 * drawn cover sets `cover` on one of its entries (only in the locale it was
 * drawn for), and the email opens on that picture instead.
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

/** Counts up to `MAX_FEATURED`, in words. */
const NUMBERS: Record<'en' | 'es', Record<number, string>> = {
  en: { 2: 'two', 3: 'three', 4: 'four', 5: 'five' },
  es: { 2: 'dos', 3: 'tres', 4: 'cuatro', 5: 'cinco' },
}

const COPY = {
  en: {
    subject: (names: string) => `New in Antwork: ${names}`,
    preheader: (month: string) => `What shipped in ${month}, with a look at each.`,
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    masthead: (month: string, year: string) => `The Antwork monthly · ${month} ${year}`,
    title: (month: string) => `What's new in ${month}`,
    intro: (month: string, n: number) =>
      n === 1
        ? `Here is what is new in Antwork this ${month}: the change worth your attention, with a look at it. Everything else is on the changelog.`
        : `Here is what is new in Antwork this ${month}: the ${NUMBERS.en[n] ?? n} changes worth your attention, each with a look at it. Everything else is on the changelog.`,
    also: 'Also this month',
    human: 'This email is from Iker. Reply any time, or unsubscribe.',
    reason: 'You get this once a month because you have an Antwork account.',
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
    masthead: (month: string, year: string) => `El mensual de Antwork · ${month} de ${year}`,
    title: (month: string) => `Novedades de ${month}`,
    intro: (month: string, n: number) =>
      n === 1
        ? `Esto es lo nuevo en Antwork este ${month}: el cambio que merece tu atención, con un vistazo. Todo lo demás está en el changelog.`
        : `Esto es lo nuevo en Antwork este ${month}: los ${NUMBERS.es[n] ?? n} cambios que merecen tu atención, cada uno con un vistazo. Todo lo demás está en el changelog.`,
    also: 'También este mes',
    human: 'Este correo es de Iker. Responde cuando quieras, o date de baja.',
    reason: 'Recibes esto una vez al mes porque tienes una cuenta de Antwork.',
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
  return url === SITE || url.startsWith(`${SITE}/`) ? withUtm(url, { campaign, content: 'item' }) : url
}

const SANS = "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"

/**
 * An item's picture, across the top of its card. Linked to the changelog
 * page, where a `video` plays; the inbox only ever gets the still or the GIF.
 */
function mediaHtml(item: ChangelogItem, href: string, width: number): string {
  if (!item.media) return ''
  const { image, alt } = item.media
  return (
    `<tr><td style="padding:0;line-height:0;font-size:0;border-bottom:1px solid ${surfaceColors.rule};">` +
    `<a href="${escapeHtml(href)}" style="display:block;text-decoration:none;">` +
    `<img src="${escapeHtml(`${SITE}${image}`)}" alt="${escapeHtml(alt)}" width="${width}" ` +
    `style="display:block;width:100%;max-width:${width}px;height:auto;border:0;border-radius:8px 8px 0 0;" /></a></td></tr>`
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
 * One featured change as a card: picture, "01", its name as a real heading
 * (the name is written for the middle of the subject line, "more AI agents",
 * so it is capitalised here), then its sentence.
 */
function featureCard(item: ChangelogItem & { featured: string }, index: number, mediaUrl: string, campaign: string, wide: boolean): string {
  const title = item.featured.charAt(0).toLocaleUpperCase() + item.featured.slice(1)
  const number = String(index + 1).padStart(2, '0')
  return (
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" bgcolor="#FFFFFF" ` +
    `style="background-color:#FFFFFF;border:1px solid ${surfaceColors.rule};border-radius:8px;border-collapse:separate;margin:0 0 12px;">` +
    mediaHtml(item, mediaUrl, wide ? 576 : 282) +
    `<tr><td style="padding:${wide ? '16px 18px 18px' : '14px 14px 16px'};">` +
    `<p style="margin:0 0 6px;font-family:${SANS};font-size:${wide ? '18px' : '15px'};line-height:1.3;font-weight:700;letter-spacing:-0.01em;color:${surfaceColors.ink};">` +
    `${emailMonoLabel(number, surfaceColors.flame)}&nbsp; ${escapeHtml(title)}</p>` +
    `<p style="margin:0;font-family:${SANS};font-size:${wide ? '14px' : '13px'};line-height:1.6;color:${surfaceColors.inkSoft};">${inlineHtml(item.text, campaign)}</p>` +
    `</td></tr></table>`
  )
}

/** The cards: the first full width, the rest two by two (a lone last one full width). */
function featureCards(featured: Array<ChangelogItem & { featured: string }>, mediaUrl: string, campaign: string): string {
  const [first, ...rest] = featured
  let html = featureCard(first, 0, mediaUrl, campaign, true)
  for (let i = 0; i < rest.length; i += 2) {
    const left = featureCard(rest[i], i + 1, mediaUrl, campaign, !rest[i + 1])
    html += rest[i + 1]
      ? emailColumns(left, featureCard(rest[i + 1], i + 2, mediaUrl, campaign, false)).replace('margin:0 0 24px;', 'margin:0;')
      : left
  }
  return html
}

/**
 * The masthead the design draws on peach: the month as a mono line, the title
 * big, and a chip per featured name.
 */
function masthead(kicker: string, title: string, names: string[]): string {
  const chips = names
    .map(
      (n) =>
        `<span style="display:inline-block;margin:0 6px 6px 0;padding:3px 8px;background-color:#FFFFFF;border:1px solid #F3D9CB;border-radius:5px;` +
        `font-family:ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;font-size:11px;color:${surfaceColors.inkSoft};">${escapeHtml(n)}</span>`
    )
    .join('')
  return emailBox(
    `<div style="margin:0 0 8px;">${emailMonoLabel(escapeHtml(kicker), '#C2410C')}</div>` +
      `<h1 style="margin:0 0 14px;font-family:${SANS};font-size:30px;line-height:1.1;font-weight:800;letter-spacing:-0.02em;color:${surfaceColors.ink};">${escapeHtml(title)}</h1>` +
      `<div>${chips}</div>`,
    { ...BOX.peach, margin: '0 0 28px' }
  ).replace('padding:14px 16px;', 'padding:24px 24px 18px;')
}

/** A month's drawn cover, full width at the top of the body, linked to the changelog. */
function coverImage(cover: { image: string; alt: string }, href: string): string {
  return (
    `<a href="${escapeHtml(href)}" style="display:block;margin:0 0 28px;text-decoration:none;line-height:0;font-size:0;">` +
    `<img src="${escapeHtml(cover.image.startsWith('/') ? `${SITE}${cover.image}` : cover.image)}" alt="${escapeHtml(cover.alt)}" width="576" style="display:block;width:100%;max-width:576px;height:auto;border:0;border-radius:8px;" />` +
    `</a>`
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
  const noticeHtml = notices.length
    ? emailBox(
        emailSectionLabel(copy.also, '#8A6D0B') + notices.map((n) => `<p style="margin:0 0 4px;">${inlineHtml(n, campaign)}</p>`).join(''),
        BOX.yellow
      )
    : ''
  const names = featured.map((i) => i.featured.charAt(0).toLocaleUpperCase() + i.featured.slice(1))
  const year = month.slice(0, 4)
  const capMonth = name.charAt(0).toLocaleUpperCase() + name.slice(1)

  const cover = entries.find((e) => e.cover)?.cover

  const html = lifecycleHtml(
    preheader,
    [
      cover
        ? coverImage(cover, withUtm(`${SITE}${copy.page}`, { campaign, content: 'cover' }))
        : masthead(copy.masthead(lang === 'es' ? name : capMonth, year), copy.title(lang === 'es' ? name : capMonth), names),
      emailText(copy.greeting),
      emailText(escapeHtml(copy.intro(name, featured.length))),
      featureCards(featured, mediaUrl, campaign),
      noticeHtml,
      `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"><tr><td align="center">${emailButton(pageUrl, copy.button)}</td></tr></table>`,
      `<div style="height:1px;line-height:1px;font-size:0;background-color:${surfaceColors.rule};margin:0 0 20px;">&nbsp;</div>`,
      emailText(copy.outro, { last: true }),
      emailSignature(lang),
    ].join(''),
    { unsubscribeLabel: copy.unsubscribe, kind: 'system', human: copy.human, reason: copy.reason, campaign }
  )

  const text = [
    copy.title(lang === 'es' ? name : capMonth),
    '',
    copy.greeting,
    '',
    copy.intro(name, featured.length),
    ...featured.flatMap((i, n) => ['', `${String(n + 1).padStart(2, '0')} ${i.featured.toUpperCase()}`, plainInline(i.text, (h) => absolute(h, campaign))]),
    ...(notices.length ? ['', copy.also.toUpperCase(), ...notices.map((n) => plainInline(n, (h) => absolute(h, campaign)))] : []),
    '',
    `${copy.button}: ${pageUrl}`,
    '',
    copy.outro,
    '',
    emailSignatureText(lang),
    '',
    copy.human,
    `${copy.unsubscribe}: ${LIQUID_UNSUBSCRIBE_URL}`,
  ].join('\n')

  return { subject: copy.subject(listOf(featured.map((i) => i.featured), lang)), preheader, html, text }
}
