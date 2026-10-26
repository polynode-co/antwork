import { surfaceColors } from '../colors'
import { emailButton, emailButtonSecondary, emailMonoLabel, emailPanel, emailSignature,
  emailSignatureText, emailText, escapeHtml } from '../email-layout'
import {
  CHANGE_TYPES,
  parseInline,
  plainInline,
  type ChangeType,
  type ChangelogEntry,
  type ChangelogItem,
  type Segment,
} from '../changelog-shared'
import { LIQUID_UNSUBSCRIBE_URL, lifecycleHtml, liquidGreeting, withUtm } from './lifecycle/shell'
import { PLATFORM_TEXT_LIMITS } from '../platforms/common/text-validations'

/** Counted from the platform list, so a new platform cannot leave the copy behind. */
const PLATFORM_COUNT = Object.keys(PLATFORM_TEXT_LIMITS).length

/**
 * The monthly "what changed" email, rendered from the changelog files.
 *
 * It is a digest, not one email per entry: a month's items are regrouped into
 * New / Improved / Fixed so the reader gets three short lists instead of five
 * dated sections. The page keeps the per-entry detail and the button goes to it.
 *
 * Sent as a PostHog broadcast, which is why it renders through `lifecycleHtml`
 * (the year in the footer is Liquid, evaluated per send) and greets with
 * `liquidGreeting`. PostHog handles the unsubscribe link and the list; this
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
    greeting: liquidGreeting((n) => `Hi ${n},`, 'Hi,'),
    intro: (n: number) =>
      n === 1 ? 'Here is what changed in Antwork this month.' : `Here are the ${n} things that changed in Antwork this month.`,
    types: { new: 'New', improved: 'Improved', fixed: 'Fixed' } satisfies Record<ChangeType, string>,
    button: 'See the full changelog',
    unsubscribe: 'Unsubscribe',
    outro: 'If something here is not working the way it says, hit reply. I read every reply myself.',
    page: '/changelog',
  },
  es: {
    subject: (month: string) => `Novedades de Antwork: ${month}`,
    greeting: liquidGreeting((n) => `Hola ${n},`, 'Hola,'),
    intro: (n: number) =>
      n === 1 ? 'Esto es lo que ha cambiado en Antwork este mes.' : `Estas son las ${n} cosas que han cambiado en Antwork este mes.`,
    types: { new: 'Nuevo', improved: 'Mejorado', fixed: 'Corregido' } satisfies Record<ChangeType, string>,
    button: 'Ver todas las novedades',
    unsubscribe: 'Darse de baja',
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
      .map(
        (i) =>
          emailText(`<span style="color:${surfaceColors.flame};">&#9632;</span>&nbsp; ${inlineHtml(i.text, campaign)}`) +
          mediaHtml(i, withUtm(`${SITE}${copy.page}`, { campaign, content: 'media' }))
      )
      .join('')
    return `<div style="margin:28px 0 12px;">${emailMonoLabel(copy.types[type])}</div>${rows}`
  }).join('')

  const html = lifecycleHtml(
    preheader,
    [
      emailText(copy.greeting),
      emailText(copy.intro(items.length)),
      sections,
      emailButton(pageUrl, copy.button),
      emailText(copy.outro, { last: true }),
      emailSignature(lang),
    ].join(''),
    { unsubscribeLabel: COPY[lang].unsubscribe }
  )

  const text = [
    copy.greeting,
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
    emailSignatureText(lang),
    '',
    `${COPY[lang].unsubscribe}: ${LIQUID_UNSUBSCRIBE_URL}`,
  ].join('\n')

  return { subject: copy.subject(label), preheader, html, text }
}


/**
 * The monthly email, one version per segment.
 *
 * The digest above reports what shipped. That is the page's job; an email's
 * job is to bring someone back, and a list of 29 changes gives nobody a reason
 * to. So each segment's email leads with the ONE step that segment has not
 * taken, with a link that lands on that step, then at most three changes
 * picked for that reader (items tagged `audience` in the changelog files),
 * then the full changelog one link away.
 *
 * Segments, in order (a person is in the first one whose step is missing):
 *   no_account   has an Antwork account, never connected a social account
 *   no_ai        has an account connected, never connected an AI
 *   not_shipped  has both, never scheduled or published a post
 *   active       has scheduled or published at least once
 * Membership is computed in PostHog (static cohorts from the Firestore
 * warehouse tables); this file only renders.
 *
 * The prompt segments link to the AI's own `?q=` entry point, so the reader
 * lands in Claude or ChatGPT with the request already typed, the same deep
 * link #1330's setup flow used.
 */

const MAX_HIGHLIGHTS = 3

interface SegmentCopy {
  subject: string
  preheader: string
  lead: string
  /** A prompt to open in the reader's AI. Absent: the CTA is a page in the app. */
  prompt?: string
  cta: string
  highlightsLabel: string
  everything: string
}

const SEGMENT_COPY: Record<Locale, Record<Segment, SegmentCopy>> = {
  en: {
    no_account: {
      subject: 'Your Antwork account is one step away from posting',
      preheader: 'Connect a social account and your AI can draft, schedule and publish for it.',
      lead:
        `You signed up for Antwork but have not connected a social account yet. That is the one step left: pick LinkedIn, X, Instagram or any of the ${PLATFORM_COUNT} platforms, approve it on their side, and you are ready.`,
      cta: 'Connect an account',
      highlightsLabel: 'Connecting got easier this month',
      everything: 'See everything that changed',
    },
    no_ai: {
      subject: 'Connect your AI and post without leaving the chat',
      preheader: 'Your account is connected. Add Antwork to Claude or ChatGPT and ask for your first post.',
      lead:
        'Your social account is connected. Now add Antwork to the AI you already use, such as Claude, ChatGPT or Cursor, and you can draft, schedule and publish from the chat.',
      cta: 'Connect your AI',
      highlightsLabel: 'New for setting up your AI',
      everything: 'See everything that changed',
    },
    not_shipped: {
      subject: 'Your first post is one message away',
      preheader: 'Everything is connected. Paste one message into your AI and have a post scheduled for tomorrow.',
      lead: 'Everything is connected. Open your AI, send this, and you will have a post scheduled for tomorrow:',
      prompt:
        "Use Antwork to show my drafts. If there are none, draft a post about what I'm working on this week. Then schedule it for tomorrow at 9:00.",
      cta: 'Open in Claude',
      highlightsLabel: 'New this month',
      everything: 'See everything that changed',
    },
    active: {
      subject: "Plan next week's posts in one message",
      preheader: 'Ask your AI for a plan, approve it, and every post is drafted and scheduled.',
      lead: 'You can plan a whole week in one message. Send this to your AI, approve the plan it shows you, and every post gets drafted and scheduled:',
      prompt: "Use Antwork to plan next week's posts for my accounts. Show me the plan first, then draft and schedule them.",
      cta: 'Open in Claude',
      highlightsLabel: 'New this month',
      everything: 'See everything that changed',
    },
  },
  es: {
    no_account: {
      subject: 'A tu cuenta de Antwork le falta un paso para publicar',
      preheader: 'Conecta una red social y tu IA podrá redactar, programar y publicar por ti.',
      lead:
        `Te registraste en Antwork pero todavía no has conectado ninguna red social. Es el único paso que falta: elige LinkedIn, X, Instagram o cualquiera de las ${PLATFORM_COUNT} plataformas, apruébalo en su web y listo.`,
      cta: 'Conectar una cuenta',
      highlightsLabel: 'Conectar es más fácil este mes',
      everything: 'Ver todas las novedades',
    },
    no_ai: {
      subject: 'Conecta tu IA y publica sin salir del chat',
      preheader: 'Tu cuenta ya está conectada. Añade Antwork a Claude o ChatGPT y pídele tu primera publicación.',
      lead:
        'Tu red social ya está conectada. Ahora añade Antwork a la IA que ya usas, como Claude, ChatGPT o Cursor, y podrás redactar, programar y publicar desde el chat.',
      cta: 'Conectar tu IA',
      highlightsLabel: 'Novedades para configurar tu IA',
      everything: 'Ver todas las novedades',
    },
    not_shipped: {
      subject: 'Tu primera publicación está a un mensaje',
      preheader: 'Todo está conectado. Pega un mensaje en tu IA y tendrás una publicación programada para mañana.',
      lead: 'Todo está conectado. Abre tu IA, envíale esto y tendrás una publicación programada para mañana:',
      prompt:
        'Usa Antwork para mostrarme mis borradores. Si no hay ninguno, redacta una publicación sobre lo que estoy haciendo esta semana. Después prográmala para mañana a las 9:00.',
      cta: 'Abrir en Claude',
      highlightsLabel: 'Novedades del mes',
      everything: 'Ver todas las novedades',
    },
    active: {
      subject: 'Planifica las publicaciones de la próxima semana en un mensaje',
      preheader: 'Pídele un plan a tu IA, apruébalo y todas las publicaciones quedan redactadas y programadas.',
      lead: 'Puedes planificar una semana entera en un mensaje. Envíale esto a tu IA, aprueba el plan que te muestre y todas las publicaciones quedarán redactadas y programadas:',
      prompt:
        'Usa Antwork para planificar las publicaciones de la próxima semana para mis cuentas. Muéstrame primero el plan y después redáctalas y prográmalas.',
      cta: 'Abrir en Claude',
      highlightsLabel: 'Novedades del mes',
      everything: 'Ver todas las novedades',
    },
  },
}

const CHATGPT_LABEL: Record<Locale, string> = { en: 'Open in ChatGPT', es: 'Abrir en ChatGPT' }
const PROMPT_LABEL: Record<Locale, string> = { en: 'Send this to your AI', es: 'Envía esto a tu IA' }
const OTHER_AI: Record<Locale, string> = {
  en: 'Using a different AI? Copy the message above into it.',
  es: '¿Usas otra IA? Copia el mensaje de arriba en ella.',
}

/** The highlights for a segment: tagged items first (oldest first), then nothing. */
export function segmentHighlights(entries: ChangelogEntry[], segment: Segment): ChangelogItem[] {
  return [...entries]
    .reverse()
    .flatMap((e) => e.items)
    .filter((i) => i.audience?.includes(segment))
    .slice(0, MAX_HIGHLIGHTS)
}

export function renderSegmentEmail(
  entries: ChangelogEntry[],
  month: string,
  segment: Segment,
  locale: string = 'en'
): ChangelogEmail {
  if (entries.length === 0) throw new Error(`No changelog entries for ${month}`)
  const lang: Locale = locale === 'es' ? 'es' : 'en'
  const copy = SEGMENT_COPY[lang][segment]
  const campaign = `changelog-${month}-${segment}`
  const greeting = COPY[lang].greeting
  const highlights = segmentHighlights(entries, segment)
  const pageUrl = withUtm(`${SITE}${COPY[lang].page}`, { campaign, content: 'changelog' })

  // `/home` opens the workspace's Connections page for every account, which
  // is where both setup steps live. Signed-out readers go through sign-in and
  // come back to it.
  const appUrl = withUtm(`${SITE}/home`, { campaign, content: 'cta' })
  const claudeUrl = copy.prompt ? `https://claude.ai/new?q=${encodeURIComponent(copy.prompt)}` : null
  const chatgptUrl = copy.prompt ? `https://chatgpt.com/?q=${encodeURIComponent(copy.prompt)}` : null

  const ctaHtml = copy.prompt
    ? [
        emailPanel(emailText(escapeHtml(copy.prompt), { last: true }), { label: PROMPT_LABEL[lang] }),
        emailButton(claudeUrl!, copy.cta),
        emailButtonSecondary(chatgptUrl!, CHATGPT_LABEL[lang]),
        emailText(OTHER_AI[lang]),
      ].join('')
    : emailButton(appUrl, copy.cta)

  const highlightsHtml = highlights.length
    ? `<div style="margin:28px 0 12px;">${emailMonoLabel(copy.highlightsLabel)}</div>` +
      highlights
        .map(
          (i) =>
            emailText(`<span style="color:${surfaceColors.flame};">&#9632;</span>&nbsp; ${inlineHtml(i.text, campaign)}`) +
            mediaHtml(i, withUtm(`${SITE}${COPY[lang].page}`, { campaign, content: 'media' }))
        )
        .join('')
    : ''

  const html = lifecycleHtml(
    copy.preheader,
    [
      emailText(greeting),
      emailText(escapeHtml(copy.lead)),
      ctaHtml,
      highlightsHtml,
      emailText(`<a href="${escapeHtml(pageUrl)}" style="color:${surfaceColors.ink};text-decoration:underline;">${escapeHtml(copy.everything)}</a>`),
      emailText(COPY[lang].outro, { last: true }),
      emailSignature(lang),
    ].join(''),
    { unsubscribeLabel: COPY[lang].unsubscribe }
  )

  const text = [
    greeting,
    '',
    copy.lead,
    ...(copy.prompt
      ? ['', `"${copy.prompt}"`, '', `${copy.cta}: ${claudeUrl}`, `${CHATGPT_LABEL[lang]}: ${chatgptUrl}`, OTHER_AI[lang]]
      : ['', `${copy.cta}: ${appUrl}`]),
    ...(highlights.length
      ? ['', copy.highlightsLabel.toUpperCase(), ...highlights.map((i) => `- ${plainInline(i.text, (h) => absolute(h, campaign))}`)]
      : []),
    '',
    `${copy.everything}: ${pageUrl}`,
    '',
    COPY[lang].outro,
    '',
    emailSignatureText(lang),
    '',
    `${COPY[lang].unsubscribe}: ${LIQUID_UNSUBSCRIBE_URL}`,
  ].join('\n')

  return { subject: copy.subject, preheader: copy.preheader, html, text }
}
