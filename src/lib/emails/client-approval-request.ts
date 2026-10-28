/**
 * To a client, from their client link: posts are waiting for their approval.
 *
 * Sent by `lib/client-links/notify.ts` at most once an hour per link, through
 * Resend (`EmailService.sendClientApprovalRequest`), because the reader has
 * no Antwork account and so no PostHog person a workflow could reach. One
 * button, to the link itself, which is the only thing the email is for.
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

export interface ClientApprovalRequestInput {
  workspaceName: string;
  /** Who shares the link, for "Iker shared…". Empty when unknown. */
  sharedByName: string;
  count: number;
  reviewUrl: string;
  locale: 'en' | 'es';
}

const COPY = {
  en: {
    subject: (n: number, ws: string) => (n === 1 ? `1 post for ${ws} is waiting for your approval` : `${n} posts for ${ws} are waiting for your approval`),
    heading: (n: number) => (n === 1 ? '1 post to review' : `${n} posts to review`),
    hi: 'Hi there,',
    body: (by: string, ws: string) =>
      by
        ? `${by} has posts for ${ws} ready, and they only go out once you approve them.`
        : `There are posts for ${ws} ready, and they only go out once you approve them.`,
    how: 'Approve a post and it goes out as planned. Request changes and your note goes back to the team. No login needed.',
    button: 'Review the posts',
    private: 'This link is private to you. If you were not expecting this email, you can ignore it.',
  },
  es: {
    subject: (n: number, ws: string) => (n === 1 ? `1 post de ${ws} espera tu aprobación` : `${n} posts de ${ws} esperan tu aprobación`),
    heading: (n: number) => (n === 1 ? '1 post para revisar' : `${n} posts para revisar`),
    hi: 'Hola,',
    body: (by: string, ws: string) =>
      by
        ? `${by} tiene posts de ${ws} listos, y solo se publican cuando los apruebes.`
        : `Hay posts de ${ws} listos, y solo se publican cuando los apruebes.`,
    how: 'Aprueba un post y sale como estaba previsto. Pide cambios y tu nota le llega al equipo. Sin iniciar sesión.',
    button: 'Revisar los posts',
    private: 'Este enlace es solo para ti. Si no esperabas este correo, puedes ignorarlo.',
  },
} as const;

export function renderClientApprovalRequest(data: ClientApprovalRequestInput): { subject: string; html: string; text: string } {
  const copy = COPY[data.locale];
  const strong = (s: string) => `<strong style="font-weight:600;">${s}</strong>`;
  const by = data.sharedByName ? strong(escapeHtml(data.sharedByName)) : '';
  const ws = strong(escapeHtml(data.workspaceName));

  const body = [
    emailHeading(copy.heading(data.count)),
    emailText(copy.hi),
    emailText(copy.body(by, ws)),
    emailText(copy.how),
    emailButton(data.reviewUrl, copy.button),
    emailNotice(copy.private),
    emailSignature(data.locale),
  ].join('\n');

  const plainBody = copy.body(data.sharedByName, data.workspaceName);
  return {
    subject: copy.subject(data.count, data.workspaceName),
    html: emailShell({ preheader: plainBody, body }),
    text: [copy.hi, '', plainBody, copy.how, '', `→ ${data.reviewUrl}`, '', copy.private, '', emailSignatureText(data.locale)].join('\n'),
  };
}
