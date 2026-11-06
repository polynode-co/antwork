import { emailButton, emailHeading, emailText } from '../../email-layout'
import type { Locale } from './blocks'
import { LIQUID_PLATFORM_NAME, bilingualEmail, homeLink, type LocalizedEmail } from './shell'
import type { LifecycleEmail } from './types'

/**
 * To a post's author when the post they sent for approval (Agency) gets its
 * answer: approved, or changes requested with the reviewer's note.
 *
 * Triggered by `post_approved` / `post_changes_requested`, which
 * `approve-post.ts` captures on the AUTHOR's person (`decisionRecipient`), so
 * the workflow reaches whoever wrote it. Its filters: `decided_by_author` is
 * not true (no email for approving your own post), and the person's
 * `notify_approval_decided` is not false (Settings → Notifications).
 *
 * The two workflows were created in PostHog on 2026-10-28 as drafts (not
 * enabled); the prd deploy's sync fills in their copy from here.
 *
 * The note is the reviewer's own text. PostHog's email renderer escapes every
 * Liquid output, so it takes no escape filter (one escaped it twice). No unsubscribe link: it answers something the
 * author asked for, like the failed-post email; the switch turns it off.
 */

const P = LIQUID_PLATFORM_NAME
const FROM_CLIENT = "event.properties.via == 'client_link'"
const NOTE = '{{ event.properties.note }}'

const WHO = {
  en: `{% if ${FROM_CLIENT} %}Your client{% else %}An admin{% endif %}`,
  es: `{% if ${FROM_CLIENT} %}Tu cliente{% else %}Un administrador{% endif %}`,
}

const APPROVED: Record<Locale, { subject: string; preheader: string; body: string; cta: string; reason: string }> = {
  en: {
    subject: `Your ${P} post was approved`,
    preheader: 'It goes out as you scheduled it.',
    body: `${WHO.en} approved your ${P} post. {% if event.properties.sent == 'published_now' %}It is publishing now.{% else %}It goes out as scheduled.{% endif %}`,
    cta: 'Open your posts',
    reason: 'You get this because you sent a post for approval in Antwork.',
  },
  es: {
    subject: `Tu post de ${P} está aprobado`,
    preheader: 'Se publica tal como lo programaste.',
    body: `${WHO.es} ha aprobado tu post de ${P}. {% if event.properties.sent == 'published_now' %}Se está publicando ahora.{% else %}Se publica tal como estaba programado.{% endif %}`,
    cta: 'Abrir tus posts',
    reason: 'Recibes esto porque enviaste un post para aprobar en Antwork.',
  },
}

const CHANGES: Record<Locale, { subject: string; preheader: string; body: string; quote: string; next: string; cta: string; reason: string }> = {
  en: {
    subject: `Changes requested on your ${P} post`,
    preheader: 'The post is back in your drafts with a note.',
    body: `${WHO.en} asked for changes on your ${P} post. It is back in your drafts.`,
    quote: `{% if event.properties.note %}Their note: "${NOTE}"{% endif %}`,
    next: 'Edit it and send it again, and it goes back for approval.',
    cta: 'Open your posts',
    reason: 'You get this because you sent a post for approval in Antwork.',
  },
  es: {
    subject: `Piden cambios en tu post de ${P}`,
    preheader: 'El post vuelve a tus borradores con una nota.',
    body: `${WHO.es} ha pedido cambios en tu post de ${P}. Vuelve a estar en tus borradores.`,
    quote: `{% if event.properties.note %}Su nota: "${NOTE}"{% endif %}`,
    next: 'Edítalo y envíalo de nuevo, y volverá a aprobación.',
    cta: 'Abrir tus posts',
    reason: 'Recibes esto porque enviaste un post para aprobar en Antwork.',
  },
}

function approved(locale: Locale): LocalizedEmail {
  const c = APPROVED[locale]
  const url = homeLink(locale, 'posts', { campaign: 'post-approved', content: 'open-posts' })
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [emailHeading(c.subject), emailText(c.body), emailButton(url, c.cta)].join('\n'),
    text: [c.subject, '', c.body, '', `${c.cta}: ${url}`].join('\n'),
  }
}

function changes(locale: Locale): LocalizedEmail {
  const c = CHANGES[locale]
  const url = homeLink(locale, 'posts', { campaign: 'post-changes-requested', content: 'open-posts' })
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailHeading(c.subject),
      emailText(c.body),
      emailText(c.quote),
      emailText(c.next),
      emailButton(url, c.cta),
    ].join('\n'),
    text: [c.subject, '', c.body, '', c.quote, '', c.next, '', `${c.cta}: ${url}`].join('\n'),
  }
}

export const postApproved: LifecycleEmail = {
  key: 'post-approved',
  name: 'Service — post approved (Agency)',
  target: { kind: 'hog_flow_action', id: '01a182e1-e7cd-0000-29a0-3c4d5f2838a5', actionId: 'email_user' },
  ...bilingualEmail({ en: approved('en'), es: approved('es') }, { campaign: 'post-approved', unsubscribe: false }),
}

export const postChangesRequested: LifecycleEmail = {
  key: 'post-changes-requested',
  name: 'Service — post changes requested (Agency)',
  target: { kind: 'hog_flow_action', id: '01a182e2-48fa-0000-da9a-709bb5bd2f3a', actionId: 'email_user' },
  ...bilingualEmail({ en: changes('en'), es: changes('es') }, { campaign: 'post-changes-requested', unsubscribe: false }),
}
