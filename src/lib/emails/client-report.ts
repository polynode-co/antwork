/**
 * To a client, from their client link: last month's report is ready.
 *
 * Sent on the 1st by `lib/client-links/report-email.ts` (the `client-reports`
 * cron), once per link and month, through Resend
 * (`EmailService.sendClientReport`): the reader has no Antwork account and so
 * no PostHog person a workflow could reach. Three numbers from the report and
 * one button to it.
 */

import { emailButton, emailEyebrow, emailHeading, emailShell, emailText, escapeHtml } from '@/lib/email-layout';
import { emailStats } from '@/lib/emails/parts';
import { preheaderOf } from '@/lib/emails/client-approval-request';

export interface ClientReportEmailInput {
  workspaceName: string;
  /** Who prepared it (the workspace owner), for "Iker prepared…". Empty when unknown. */
  preparedByName: string;
  /**
   * Where the client's reply goes: the workspace's owner. Optional; without it
   * replies go to Antwork's own reply-to and the footer does not promise the
   * team will read them.
   */
  replyTo?: string;
  /** "October", in the email's language. */
  monthName: string;
  posts: number;
  /** Null when no network measured views; the line leaves it out. */
  views: { value: number; label: string } | null;
  engagements: number | null;
  reportUrl: string;
  locale: 'en' | 'es';
}

const COPY = {
  en: {
    subject: (month: string, ws: string) => `Your ${month} report from ${ws}`,
    eyebrow: (month: string) => `Monthly report · ${month}`,
    heading: (month: string) => `Your ${month} report`,
    body: (by: string, ws: string, month: string) =>
      by
        ? `Hi there, ${by} prepared the ${month} report for ${ws}: what went out on your accounts, and what worked.`
        : `Hi there, the ${month} report for ${ws} is ready: what went out on your accounts, and what worked.`,
    posts: 'posts published',
    engagements: 'engagements',
    button: 'See the report',
    private: 'This link is private to you. If you were not expecting this email, you can ignore it.',
    reply: (by: string, ws: string) => (by ? `Questions about the report? Reply and it goes to ${by} at ${ws}.` : `Questions about the report? Reply and it goes to the ${ws} team.`),
  },
  es: {
    subject: (month: string, ws: string) => `Tu informe de ${month} de ${ws}`,
    eyebrow: (month: string) => `Informe mensual · ${month}`,
    heading: (month: string) => `Tu informe de ${month}`,
    body: (by: string, ws: string, month: string) =>
      by
        ? `Hola, ${by} ha preparado el informe de ${month} de ${ws}: lo que salió en tus cuentas y lo que funcionó.`
        : `Hola, el informe de ${month} de ${ws} está listo: lo que salió en tus cuentas y lo que funcionó.`,
    posts: 'posts publicados',
    engagements: 'interacciones',
    button: 'Ver el informe',
    private: 'Este enlace es solo para ti. Si no esperabas este correo, puedes ignorarlo.',
    reply: (by: string, ws: string) => (by ? `¿Dudas sobre el informe? Responde y le llega a ${by} en ${ws}.` : `¿Dudas sobre el informe? Responde y le llega al equipo de ${ws}.`),
  },
} as const;

/**
 * A `client` email from "<Workspace> via Antwork" (`EmailService.sendClientReport`):
 * the workspace's mark leads, the month's numbers sit in cells, one button.
 */
export function renderClientReport(data: ClientReportEmailInput): { subject: string; html: string; text: string } {
  const copy = COPY[data.locale];
  const number = new Intl.NumberFormat(data.locale);
  const strong = (s: string) => `<strong style="font-weight:600;">${s}</strong>`;
  const by = data.preparedByName ? strong(escapeHtml(data.preparedByName)) : '';
  const ws = strong(escapeHtml(data.workspaceName));

  const stats = [
    { value: number.format(data.posts), label: copy.posts },
    ...(data.views ? [{ value: number.format(data.views.value), label: data.views.label }] : []),
    ...(data.engagements !== null ? [{ value: number.format(data.engagements), label: copy.engagements }] : []),
  ];

  const body = [
    emailEyebrow(escapeHtml(copy.eyebrow(data.monthName))),
    emailHeading(escapeHtml(copy.heading(data.monthName))),
    emailText(copy.body(by, ws, data.monthName)),
    emailStats(stats.map((s) => ({ value: escapeHtml(s.value), label: escapeHtml(s.label) }))),
    '<div style="height:20px;line-height:20px;font-size:0;">&nbsp;</div>',
    emailButton(data.reportUrl, copy.button),
  ].join('\n');

  const plainBody = copy.body(data.preparedByName, data.workspaceName, data.monthName);
  const reply = data.replyTo ? copy.reply(data.preparedByName, data.workspaceName) : '';
  return {
    subject: copy.subject(data.monthName, data.workspaceName),
    html: emailShell({
      preheader: preheaderOf(plainBody),
      body,
      kind: 'client',
      brand: { name: data.workspaceName },
      human: escapeHtml(copy.private),
      ...(reply ? { reason: escapeHtml(reply) } : {}),
    }),
    text: [
      copy.heading(data.monthName),
      '',
      plainBody,
      stats.map((s) => `${s.value} ${s.label}`).join(' · '),
      '',
      `${copy.button}: ${data.reportUrl}`,
      '',
      copy.private,
      ...(reply ? [reply] : []),
    ].join('\n'),
  };
}
