/**
 * The workspace invitation: a member asked someone to join a workspace.
 *
 * One button, because accepting is the only thing the link does; ignoring the
 * email is how you decline, and the invite lapses after seven days. Plain text
 * alongside, since the email exists to deliver a link (see `data-deletion.ts`).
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

export interface WorkspaceInviteInput {
  invitedByName: string;
  workspaceName: string;
  acceptUrl: string;
  locale: 'en' | 'es';
}

const COPY = {
  en: {
    subject: (by: string, ws: string) => `${by} invited you to ${ws} on Antwork`,
    heading: (ws: string) => `Join ${ws} on Antwork`,
    hi: 'Hi there,',
    body: (by: string, ws: string) =>
      `${by} invited you to the ${ws} workspace on Antwork, where you can draft, schedule and publish its posts together.`,
    free: 'Being a member is free.',
    button: 'Accept invitation',
    expires: 'This invitation expires in 7 days. If you were not expecting it, ignore this email.',
  },
  es: {
    subject: (by: string, ws: string) => `${by} te ha invitado a ${ws} en Antwork`,
    heading: (ws: string) => `Únete a ${ws} en Antwork`,
    hi: 'Hola,',
    body: (by: string, ws: string) =>
      `${by} te ha invitado al espacio de trabajo ${ws} en Antwork, donde podéis redactar, programar y publicar sus posts juntos.`,
    free: 'Ser miembro es gratis.',
    button: 'Aceptar invitación',
    expires: 'Esta invitación caduca en 7 días. Si no la esperabas, ignora este correo.',
  },
} as const;

export function renderWorkspaceInvite(data: WorkspaceInviteInput): { subject: string; html: string; text: string } {
  const copy = COPY[data.locale];
  const by = escapeHtml(data.invitedByName);
  const ws = escapeHtml(data.workspaceName);
  const strong = (s: string) => `<strong style="font-weight:600;">${s}</strong>`;

  const body = [
    emailHeading(copy.heading(ws)),
    emailText(copy.hi),
    emailText(copy.body(strong(by), strong(ws))),
    emailText(copy.free),
    emailButton(data.acceptUrl, copy.button),
    emailNotice(copy.expires),
    emailSignature(data.locale),
  ].join('\n');

  return {
    subject: copy.subject(data.invitedByName, data.workspaceName),
    html: emailShell({ preheader: copy.body(data.invitedByName, data.workspaceName), body }),
    text: [
      copy.hi,
      '',
      copy.body(data.invitedByName, data.workspaceName),
      copy.free,
      '',
      `→ ${data.acceptUrl}`,
      '',
      copy.expires,
      '',
      emailSignatureText(data.locale),
    ].join('\n'),
  };
}
