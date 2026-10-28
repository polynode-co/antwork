/**
 * To a client, from their client link: last month's report is ready.
 *
 * Sent on the 1st by `lib/client-links/report-email.ts` (the `client-reports`
 * cron), once per link and month, through Resend
 * (`EmailService.sendClientReport`): the reader has no Antwork account and so
 * no PostHog person a workflow could reach. Three numbers from the report and
 * one button to it.
 */

import {
  emailButton,
  emailHeading,
  emailNotice,
  emailShell,
  emailSignature,
  emailSignatureText,
  emailText,
  escapeHtml,
} from '@/lib/email-layout';

export interface ClientReportEmailInput {
  workspaceName: string;
  /** Who prepared it (the workspace owner), for "Iker prepared…". Empty when unknown. */
  preparedByName: string;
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
    heading: (month: string) => `Your ${month} report`,
    hi: 'Hi there,',
    body: (by: string, ws: string, month: string) =>
      by
        ? `${by} prepared the ${month} report for ${ws}: what went out on your accounts, and what worked.`
        : `The ${month} report for ${ws} is ready: what went out on your accounts, and what worked.`,
    posts: (n: string) => `${n} posts published`,
    engagements: (n: string) => `${n} engagements`,
    button: 'See the report',
    private: 'This link is private to you. If you were not expecting this email, you can ignore it.',
  },
  es: {
    subject: (month: string, ws: string) => `Tu informe de ${month} de ${ws}`,
    heading: (month: string) => `Tu informe de ${month}`,
    hi: 'Hola,',
    body: (by: string, ws: string, month: string) =>
      by
        ? `${by} ha preparado el informe de ${month} de ${ws}: lo que salió en tus cuentas y lo que funcionó.`
        : `El informe de ${month} de ${ws} está listo: lo que salió en tus cuentas y lo que funcionó.`,
    posts: (n: string) => `${n} posts publicados`,
    engagements: (n: string) => `${n} interacciones`,
    button: 'Ver el informe',
    private: 'Este enlace es solo para ti. Si no esperabas este correo, puedes ignorarlo.',
  },
} as const;

export function renderClientReport(data: ClientReportEmailInput): { subject: string; html: string; text: string } {
  const copy = COPY[data.locale];
  const number = new Intl.NumberFormat(data.locale);
  const strong = (s: string) => `<strong style="font-weight:600;">${s}</strong>`;
  const by = data.preparedByName ? strong(escapeHtml(data.preparedByName)) : '';
  const ws = strong(escapeHtml(data.workspaceName));

  const stats = [
    copy.posts(number.format(data.posts)),
    ...(data.views ? [`${number.format(data.views.value)} ${data.views.label}`] : []),
    ...(data.engagements !== null ? [copy.engagements(number.format(data.engagements))] : []),
  ];

  const body = [
    emailHeading(copy.heading(data.monthName)),
    emailText(copy.hi),
    emailText(copy.body(by, ws, data.monthName)),
    emailText(stats.map((s) => strong(escapeHtml(s))).join(' · ')),
    emailButton(data.reportUrl, copy.button),
    emailNotice(copy.private),
    emailSignature(data.locale),
  ].join('\n');

  const plainBody = copy.body(data.preparedByName, data.workspaceName, data.monthName);
  return {
    subject: copy.subject(data.monthName, data.workspaceName),
    html: emailShell({ preheader: plainBody, body }),
    text: [copy.hi, '', plainBody, stats.join(' · '), '', `→ ${data.reportUrl}`, '', copy.private, '', emailSignatureText(data.locale)].join(
      '\n'
    ),
  };
}
