import { emailHeading, emailText } from '../../email-layout'
import type { Locale } from './blocks'
import { emailActions, emailActionsText } from './notice-blocks'
import { bilingualEmail, homeLink, type LocalizedEmail } from './shell'
import type { LifecycleEmail } from './types'

const CAMPAIGN = 'issue-report-fixed'

/** Set on the event by `notifyFixedReports` (`src/lib/issue-tracker/fixed-reports.ts`). */
const REPORTED_ON = {
  en: '{{ event.properties.reported_on_en }}',
  es: '{{ event.properties.reported_on_es }}',
}
const REFERENCE = '{{ event.properties.reference }}'

const COPY: Record<Locale, { subject: string; preheader: string; heading: string; lead: string; next: string; cta: string; reason: string }> = {
  en: {
    subject: `The problem you reported on ${REPORTED_ON.en} is fixed`,
    preheader: 'The fix is live in Antwork now.',
    heading: 'The problem you reported is fixed',
    lead: `On ${REPORTED_ON.en} your AI reported a problem with Antwork for you (reference ${REFERENCE}). It is fixed, and the fix is live now.`,
    next: 'If it still happens, reply to this email and tell me what you see. Thanks for reporting it.',
    cta: 'Open your posts',
    reason: 'You get this because your AI reported a problem with Antwork on your behalf.',
  },
  es: {
    subject: `El problema que reportaste el ${REPORTED_ON.es} está resuelto`,
    preheader: 'La solución ya está activa en Antwork.',
    heading: 'El problema que reportaste está resuelto',
    lead: `El ${REPORTED_ON.es} tu IA reportó por ti un problema con Antwork (referencia ${REFERENCE}). Está resuelto y la solución ya está activa.`,
    next: 'Si vuelve a pasar, responde a este email y cuéntame qué ves. Gracias por reportarlo.',
    cta: 'Abrir tus posts',
    reason: 'Recibes esto porque tu IA reportó un problema con Antwork en tu nombre.',
  },
}

function render(locale: Locale): LocalizedEmail {
  const c = COPY[locale]
  const button = { href: homeLink(locale, 'posts', { campaign: CAMPAIGN, content: 'open-posts' }), label: c.cta }
  return {
    subject: c.subject,
    preheader: c.preheader,
    reason: c.reason,
    body: [emailHeading(c.heading), emailText(c.lead), emailText(c.next), emailActions(button)].join('\n'),
    text: [c.heading, '', c.lead, '', c.next, '', emailActionsText(button)].join('\n'),
  }
}

/**
 * To a user whose AI reported a problem through MCP `report_issue`, once the
 * tracker issue it went into is closed as fixed and the fix is in a release.
 *
 * Triggered by `issue_report_fixed`, captured on the reporter's person by the
 * fix sweep (`src/lib/issue-tracker/fixed-reports.ts`), once per reporter per
 * issue. Signed by Iker, with an unsubscribe link: the workflow honours the
 * person's email opt-out.
 *
 * Not in PostHog yet: the workflow (trigger `issue_report_fixed`, one email
 * step) is created there by hand, then this target becomes its address.
 */
export const issueReportFixed: LifecycleEmail = {
  key: 'issue-report-fixed',
  name: 'AI report — problem fixed',
  target: { kind: 'unpublished' },
  sender: 'iker',
  ...bilingualEmail({ en: render('en'), es: render('es') }, { campaign: CAMPAIGN }),
}
