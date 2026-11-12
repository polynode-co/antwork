/**
 * To a client, from their client link: posts are waiting for their approval.
 *
 * Sent by `lib/client-links/notify.ts` at most once an hour per link, through
 * Resend (`EmailService.sendClientApprovalRequest`), because the reader has
 * no Antwork account and so no PostHog person a workflow could reach. One
 * button, to the link itself, which is the only thing the email is for.
 */

import { emailButton, emailEyebrow, emailHeading, emailPanel, emailShell, emailText, escapeHtml } from '@/lib/email-layout';
import { emailCells } from '@/lib/emails/parts';
import { surfaceColors } from '@/lib/colors';

export interface ClientApprovalRequestInput {
  workspaceName: string;
  /** Who shares the link, for "Iker shared…". Empty when unknown. */
  sharedByName: string;
  /**
   * Where the client's reply goes: the workspace's owner. Optional; without it
   * replies go to Antwork's own reply-to and the footer does not promise the
   * team will read them.
   */
  replyTo?: string;
  count: number;
  reviewUrl: string;
  locale: 'en' | 'es';
}

const COPY = {
  en: {
    subject: (n: number, ws: string) => (n === 1 ? `1 post for ${ws} is waiting for your approval` : `${n} posts for ${ws} are waiting for your approval`),
    eyebrow: 'Waiting for you',
    heading: (n: number) => (n === 1 ? '1 post to review' : `${n} posts to review`),
    body: (by: string, ws: string) =>
      by
        ? `Hi there, ${by} has posts for ${ws} ready, and they only go out once you approve them.`
        : `Hi there, there are posts for ${ws} ready, and they only go out once you approve them.`,
    how: [
      ['Approve', 'It goes out as planned.'],
      ['Request changes', 'Your note goes back to the team.'],
      ['No login', 'Open the link, that’s it.'],
    ],
    button: 'Review the posts',
    private: 'This link is private to you. If you were not expecting this email, you can ignore it.',
    reply: (by: string, ws: string) => (by ? `Questions about these posts? Reply and it goes to ${by} at ${ws}.` : `Questions about these posts? Reply and it goes to the ${ws} team.`),
  },
  es: {
    subject: (n: number, ws: string) => (n === 1 ? `1 post de ${ws} espera tu aprobación` : `${n} posts de ${ws} esperan tu aprobación`),
    eyebrow: 'Te esperan',
    heading: (n: number) => (n === 1 ? '1 post para revisar' : `${n} posts para revisar`),
    body: (by: string, ws: string) =>
      by
        ? `Hola, ${by} tiene posts de ${ws} listos, y solo se publican cuando los apruebes.`
        : `Hola, hay posts de ${ws} listos, y solo se publican cuando los apruebes.`,
    how: [
      ['Aprobar', 'Sale como estaba previsto.'],
      ['Pedir cambios', 'Tu nota le llega al equipo.'],
      ['Sin iniciar sesión', 'Abre el enlace y listo.'],
    ],
    button: 'Revisar los posts',
    private: 'Este enlace es solo para ti. Si no esperabas este correo, puedes ignorarlo.',
    reply: (by: string, ws: string) => (by ? `¿Dudas sobre estos posts? Responde y le llega a ${by} en ${ws}.` : `¿Dudas sobre estos posts? Responde y le llega al equipo de ${ws}.`),
  },
} as const;

/** The lead without its greeting, capitalised: what the inbox previews. */
export const preheaderOf = (lead: string) => {
  const s = lead.replace(/^(Hi there|Hola), /, '');
  return s.charAt(0).toUpperCase() + s.slice(1);
};

const SANS = "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

/**
 * A `client` email: the workspace's mark and name lead, Antwork is the small
 * "Sent with Antwork" credit, and no one signs it. From "<Workspace> via
 * Antwork" (`EmailService.sendClientApprovalRequest`).
 */
export function renderClientApprovalRequest(data: ClientApprovalRequestInput): { subject: string; html: string; text: string } {
  const copy = COPY[data.locale];
  const strong = (s: string) => `<strong style="font-weight:600;">${s}</strong>`;
  const by = data.sharedByName ? strong(escapeHtml(data.sharedByName)) : '';
  const ws = strong(escapeHtml(data.workspaceName));
  const cell = ([title, line]: readonly string[]) =>
    `<div style="font-family:${SANS};font-size:13.5px;font-weight:600;color:${surfaceColors.ink};margin:0 0 4px;">${title}</div>` +
    `<div style="font-family:${SANS};font-size:12.5px;line-height:1.5;color:${surfaceColors.inkSoft};">${line}</div>`;

  const body = [
    emailEyebrow(copy.eyebrow),
    emailHeading(copy.heading(data.count)),
    emailText(copy.body(by, ws)),
    emailPanel(emailCells(copy.how.map(cell))),
    emailButton(data.reviewUrl, copy.button),
  ].join('\n');

  const plainBody = copy.body(data.sharedByName, data.workspaceName);
  // The reply line only when a reply really reaches the workspace.
  const reply = data.replyTo ? copy.reply(data.sharedByName, data.workspaceName) : '';
  return {
    subject: copy.subject(data.count, data.workspaceName),
    html: emailShell({
      preheader: preheaderOf(plainBody),
      body,
      kind: 'client',
      brand: { name: data.workspaceName },
      human: escapeHtml(copy.private),
      ...(reply ? { reason: escapeHtml(reply) } : {}),
    }),
    text: [
      copy.heading(data.count),
      '',
      plainBody,
      '',
      ...copy.how.map(([title, line]) => `${title}: ${line}`),
      '',
      `${copy.button}: ${data.reviewUrl}`,
      '',
      copy.private,
      ...(reply ? [reply] : []),
    ].join('\n'),
  };
}
