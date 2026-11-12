/**
 * The workspace invitation: a member asked someone to join a workspace.
 *
 * One button, because accepting is the only thing the link does; ignoring the
 * email is how you decline, and the invite lapses after seven days. Plain text
 * alongside, since the email exists to deliver a link (see `data-deletion.ts`).
 */

import {
  emailButton,
  emailEyebrow,
  emailHeading,
  emailHero,
  emailPanel,
  emailShell,
  emailText,
  escapeHtml,
} from '@/lib/email-layout';
import { emailFacts, emailSmall } from '@/lib/emails/parts';

export interface WorkspaceInviteInput {
  invitedByName: string;
  workspaceName: string;
  acceptUrl: string;
  locale: 'en' | 'es';
}

const COPY = {
  en: {
    subject: (by: string, ws: string) => `${by} invited you to ${ws} on Antwork`,
    eyebrow: (ws: string) => `Invitation · ${ws}`,
    heading: (ws: string) => `Join ${ws} on Antwork`,
    body: (by: string, ws: string) =>
      `${by} invited you to the ${ws} workspace on Antwork, where you can draft, schedule and publish its posts together.`,
    lead: (body: string) => `Hi there, ${body} Being a member is free.`,
    facts: { workspace: 'Workspace', by: 'Invited by', expires: 'Expires' },
    expiresIn: 'in 7 days',
    button: 'Accept invitation',
    expires: 'This invitation expires in 7 days. If you were not expecting it, ignore this email.',
    human: 'Not sure what this is? Reply to this email. It goes to Iker, who reads every one.',
    reason: (by: string) => `You get this because ${by} invited this address to a workspace on Antwork.`,
    alt: 'A workspace card with your invitation',
  },
  es: {
    subject: (by: string, ws: string) => `${by} te ha invitado a ${ws} en Antwork`,
    eyebrow: (ws: string) => `Invitación · ${ws}`,
    heading: (ws: string) => `Únete a ${ws} en Antwork`,
    body: (by: string, ws: string) =>
      `${by} te ha invitado al espacio de trabajo ${ws} en Antwork, donde podéis redactar, programar y publicar sus posts juntos.`,
    lead: (body: string) => `Hola, ${body} Ser miembro es gratis.`,
    facts: { workspace: 'Espacio', by: 'Te invita', expires: 'Caduca' },
    expiresIn: 'en 7 días',
    button: 'Aceptar invitación',
    expires: 'Esta invitación caduca en 7 días. Si no la esperabas, ignora este correo.',
    human: '¿No sabes qué es esto? Responde a este correo. Le llega a Iker, que los lee todos.',
    reason: (by: string) => `Recibes esto porque ${by} invitó a esta dirección a un espacio de trabajo en Antwork.`,
    alt: 'Una tarjeta del espacio de trabajo con tu invitación',
  },
} as const;

/**
 * Sent by Antwork (`EmailService.sendWorkspaceInvite`, display name "Antwork"),
 * a `system` email: band, the workspace-invite hero, the invite's facts, one
 * button. No signature; the footer says a reply reaches Iker.
 */
export function renderWorkspaceInvite(data: WorkspaceInviteInput): { subject: string; html: string; text: string } {
  const copy = COPY[data.locale];
  const by = escapeHtml(data.invitedByName);
  const ws = escapeHtml(data.workspaceName);
  const strong = (s: string) => `<strong style="font-weight:600;">${s}</strong>`;

  const body = [
    emailEyebrow(copy.eyebrow(ws)),
    emailHeading(copy.heading(ws)),
    emailText(copy.lead(copy.body(strong(by), strong(ws)))),
    emailPanel(
      emailFacts([
        [copy.facts.workspace, ws],
        [copy.facts.by, by],
        [copy.facts.expires, copy.expiresIn],
      ]),
    ),
    emailButton(data.acceptUrl, copy.button),
    emailSmall(copy.expires),
  ].join('\n');

  const plainBody = copy.body(data.invitedByName, data.workspaceName);
  return {
    subject: copy.subject(data.invitedByName, data.workspaceName),
    html: emailShell({
      preheader: plainBody,
      body,
      kind: 'system',
      hero: emailHero('workspace-invite', copy.alt),
      human: copy.human,
      reason: escapeHtml(copy.reason(data.invitedByName)),
    }),
    text: [
      copy.heading(data.workspaceName),
      '',
      copy.lead(plainBody),
      '',
      `→ ${data.acceptUrl}`,
      '',
      copy.expires,
      '',
      copy.human,
    ].join('\n'),
  };
}
