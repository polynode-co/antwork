/**
 * The workspace invitation.
 *
 * Nothing calls `EmailService.sendWorkspaceInvitation` today — the only trace
 * of the feature left in the app is the `workspace_invitations` collection that
 * the hard-delete cascade clears. It is restyled with the rest rather than left
 * on the old design, because the alternative is a dead email that comes back to
 * life looking like 2024 the day someone wires up team invites.
 *
 * Its two buttons were a green Accept and a red Decline. The design language
 * has one accent and it is not a traffic light: accept is the ink button,
 * decline is the outlined one.
 */

import {
  emailButton,
  emailButtonPair,
  emailButtonSecondary,
  emailHeading,
  emailMetaRow,
  emailNotice,
  emailPanel,
  emailShell,
  emailSignature,
  emailText,
  escapeHtml,
} from '@/lib/email-layout';

export interface WorkspaceInvitationInput {
  invitedByName: string;
  workspaceName: string;
  role: string;
  acceptUrl: string;
  declineUrl: string;
}

export function renderWorkspaceInvitation(data: WorkspaceInvitationInput): string {
  const workspace = escapeHtml(data.workspaceName);
  const invitedBy = escapeHtml(data.invitedByName);
  const role = escapeHtml(data.role.charAt(0).toUpperCase() + data.role.slice(1));

  const body = [
    emailHeading(`You’ve been invited to ${workspace}`),
    emailText('Hi there,'),
    emailText(
      `<strong style="color:#1A1A1A;font-weight:600;">${invitedBy}</strong> invited you to collaborate on the <strong style="color:#1A1A1A;font-weight:600;">${workspace}</strong> workspace on Antwork.`,
    ),
    emailPanel(
      [
        emailMetaRow('Workspace', workspace),
        emailMetaRow('Invited by', invitedBy),
        emailMetaRow('Role', role),
      ].join(''),
      { label: 'Invitation' },
    ),
    emailText('Accept to start planning and publishing content together.'),
    emailButtonPair(
      emailButton(data.acceptUrl, 'Accept invitation'),
      emailButtonSecondary(data.declineUrl, 'Decline'),
    ),
    emailNotice('This invitation expires in 7 days.'),
    emailSignature(),
  ].join('\n');

  return emailShell({
    preheader: `${invitedBy} invited you to the ${workspace} workspace on Antwork.`,
    body,
  });
}
