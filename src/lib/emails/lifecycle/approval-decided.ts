import { emailButton, emailEyebrow, emailHeading, emailHero, emailMonoLabel, emailText } from '../../email-layout'
import type { Locale } from './blocks'
import { LINK_COLOR, emailTag, noticePanel } from './notice-blocks'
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

const BY = {
  en: `{% if ${FROM_CLIENT} %}by your client{% else %}by an admin{% endif %}`,
  es: `{% if ${FROM_CLIENT} %}por tu cliente{% else %}por un administrador{% endif %}`,
}

interface ApprovedCopy {
  eyebrow: string
  subject: string
  preheader: string
  body: string
  panelHead: string
  tag: string
  cta: string
  human: string
  reason: string
}

const APPROVED: Record<Locale, ApprovedCopy> = {
  en: {
    eyebrow: `Approval · ${P}`,
    subject: `Your ${P} post was approved`,
    preheader: 'It goes out as you scheduled it.',
    body: `${WHO.en} approved your ${P} post. {% if event.properties.sent == 'published_now' %}It is publishing now.{% else %}It goes out as scheduled.{% endif %}`,
    panelHead: `${P} post`,
    tag: `approved ${BY.en}`,
    cta: 'Open your posts',
    human: 'Questions? Reply to this email. It goes to Iker, who reads every one.',
    reason: 'You get this because you sent a post for approval in Antwork.',
  },
  es: {
    eyebrow: `Aprobación · ${P}`,
    subject: `Tu post de ${P} está aprobado`,
    preheader: 'Se publica tal como lo programaste.',
    body: `${WHO.es} ha aprobado tu post de ${P}. {% if event.properties.sent == 'published_now' %}Se está publicando ahora.{% else %}Se publica tal como estaba programado.{% endif %}`,
    panelHead: `Post de ${P}`,
    tag: `aprobado ${BY.es}`,
    cta: 'Abrir tus posts',
    human: '¿Preguntas? Responde a este email. Le llega a Iker, que los lee todos.',
    reason: 'Recibes esto porque enviaste un post para aprobar en Antwork.',
  },
}

interface ChangesCopy {
  eyebrow: string
  subject: string
  preheader: string
  body: string
  panelHead: string
  tag: string
  noteLabel: string
  next: string
  cta: string
  human: string
  reason: string
}

const CHANGES: Record<Locale, ChangesCopy> = {
  en: {
    eyebrow: `Approval · ${P}`,
    subject: `Changes requested on your ${P} post`,
    preheader: 'The post is back in your drafts with a note.',
    body: `${WHO.en} asked for changes on your ${P} post. It is back in your drafts.`,
    panelHead: `${P} post`,
    tag: 'back in drafts',
    noteLabel: 'Their note',
    next: 'Edit it and send it again, and it goes back for approval.',
    cta: 'Open your posts',
    human: 'Questions? Reply to this email. It goes to Iker, who reads every one.',
    reason: 'You get this because you sent a post for approval in Antwork.',
  },
  es: {
    eyebrow: `Aprobación · ${P}`,
    subject: `Piden cambios en tu post de ${P}`,
    preheader: 'El post vuelve a tus borradores con una nota.',
    body: `${WHO.es} ha pedido cambios en tu post de ${P}. Vuelve a estar en tus borradores.`,
    panelHead: `Post de ${P}`,
    tag: 'de vuelta en borradores',
    noteLabel: 'Su nota',
    next: 'Edítalo y envíalo de nuevo, y volverá a aprobación.',
    cta: 'Abrir tus posts',
    human: '¿Preguntas? Responde a este email. Le llega a Iker, que los lee todos.',
    reason: 'Recibes esto porque enviaste un post para aprobar en Antwork.',
  },
}

const HAS_NOTE = (inner: string) => `{% if event.properties.note %}${inner}{% endif %}`

/** The reviewer's note, quoted under a flame rule. */
function noteHtml(label: string): string {
  return HAS_NOTE(
    `<div style="margin:0 0 8px;">${emailMonoLabel(label)}</div><p style="margin:0;padding:2px 0 2px 14px;border-left:2px solid ${LINK_COLOR};font-family:Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;font-size:14px;line-height:1.6;font-style:italic;color:#1A1A1A;">“${NOTE}”</p>`
  )
}

function approved(locale: Locale): LocalizedEmail {
  const c = APPROVED[locale]
  const url = homeLink(locale, 'posts', { campaign: 'post-approved', content: 'open-posts' })
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailEyebrow(c.eyebrow),
      emailHeading(c.subject),
      emailText(c.body),
      noticePanel({ head: c.panelHead, tag: emailTag(c.tag, 'ok') }),
      emailButton(url, c.cta),
    ].join('\n'),
    text: [c.subject, '', c.body, '', `${c.cta}: ${url}`].join('\n'),
  }
}

function changes(locale: Locale): LocalizedEmail {
  const c = CHANGES[locale]
  const url = homeLink(locale, 'posts', { campaign: 'post-changes-requested', content: 'open-posts' })
  const quote = HAS_NOTE(`${c.noteLabel}: "${NOTE}"`)
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [
      emailEyebrow(c.eyebrow),
      emailHeading(c.subject),
      emailText(c.body),
      noticePanel({ head: c.panelHead, tag: emailTag(c.tag, 'flame'), body: noteHtml(c.noteLabel) }),
      emailText(c.next),
      emailButton(url, c.cta),
    ].join('\n'),
    text: [c.subject, '', c.body, '', quote, '', c.next, '', `${c.cta}: ${url}`].join('\n'),
  }
}

export const postApproved: LifecycleEmail = {
  key: 'post-approved',
  name: 'Service — post approved (Agency)',
  target: { kind: 'hog_flow_action', id: '01a182e1-e7cd-0000-29a0-3c4d5f2838a5', actionId: 'email_user' },
  sender: 'antwork',
  ...bilingualEmail(
    { en: approved('en'), es: approved('es') },
    {
      campaign: 'post-approved',
      unsubscribe: false,
      kind: 'system',
      hero: emailHero('post-approved', 'A post marked approved'),
      human: { en: APPROVED.en.human, es: APPROVED.es.human },
    }
  ),
}

export const postChangesRequested: LifecycleEmail = {
  key: 'post-changes-requested',
  name: 'Service — post changes requested (Agency)',
  target: { kind: 'hog_flow_action', id: '01a182e2-48fa-0000-da9a-709bb5bd2f3a', actionId: 'email_user' },
  sender: 'antwork',
  ...bilingualEmail(
    { en: changes('en'), es: changes('es') },
    {
      campaign: 'post-changes-requested',
      unsubscribe: false,
      kind: 'system',
      hero: emailHero('changes-requested', 'A draft with a note on it'),
      human: { en: CHANGES.en.human, es: CHANGES.es.human },
    }
  ),
}
