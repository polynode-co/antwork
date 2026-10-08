/**
 * The three data-deletion emails: the verification we send the requester, the
 * confirmation once it is done, and the notification to ourselves.
 *
 * All three were hand-rolled HTML inside `email-service.ts` — a green heading
 * here, a red one there, an amber warning box, a `#FFC700` button in a gold the
 * product no longer uses. They are also the emails a platform reviewer reads
 * when auditing our data-deletion flow, so they are worth looking deliberate.
 *
 * The verification email keeps a plain-text alternative. It is the one email in
 * the set that is useless if the HTML does not render: it exists to deliver a
 * link, and a client that strips markup would otherwise hand the reader a blank
 * message.
 */

import {
  emailButton,
  emailCode,
  emailHeading,
  emailMetaRow,
  emailNotice,
  emailPanel,
  emailShell,
  emailSignature,
  emailSignatureText,
  emailText,
  escapeHtml,
} from '@/lib/email-layout';
import { surfaceColors } from '@/lib/colors';
import { getPlatformDisplayName } from '@/lib/platform-utils';

const { ink, inkSoft, inkMuted } = surfaceColors;

const SANS =
  "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

export interface DeletionVerificationContent {
  html: string;
  text: string;
}

export function renderDataDeletionVerification(
  displayName: string,
  verificationLink: string,
): DeletionVerificationContent {
  const body = [
    emailHeading('Confirm your data deletion request'),
    emailText(`Hey ${escapeHtml(displayName)},`),
    emailText(
      'We received a request to delete your social media data from Antwork. This will permanently remove all your connected accounts, access tokens, and cached content. Your Antwork account itself will remain active.',
    ),
    emailButton(verificationLink, 'Confirm deletion request'),
    emailNotice(
      'This link expires in 24 hours. If you didn’t request this, ignore this email — nothing will be deleted.',
    ),
    emailSignature(),
  ].join('\n');

  return {
    html: emailShell({
      preheader: 'Confirm the request to delete your connected social accounts.',
      body,
    }),
    text: [
      `Hey ${displayName},`,
      '',
      'We received a request to delete your social media data from Antwork. This will permanently remove all your connected accounts, access tokens, and cached content. Your Antwork account itself will remain active.',
      '',
      'If you requested this, confirm here:',
      '',
      `→ ${verificationLink}`,
      '',
      'This link expires in 24 hours. If you didn’t request this, ignore this email — nothing will be deleted.',
      '',
      emailSignatureText(),
    ].join('\n'),
  };
}

export interface DeletionConfirmationInput {
  displayName: string;
  confirmationCode: string;
  deletedAccountsCount: number;
  deletedPlatforms: string[];
  statusUrl: string;
}

export function renderDataDeletionConfirmation(data: DeletionConfirmationInput): string {
  // `getPlatformDisplayName`, not a capitalize: the old inline version rendered
  // "Linkedin" and "Tiktok" in the one email a user keeps as a record.
  const platforms =
    data.deletedPlatforms.length > 0
      ? data.deletedPlatforms.map(getPlatformDisplayName).join(', ')
      : 'None';

  const whatWasDeleted = ['All stored social account connections', 'Authentication tokens and access tokens', 'Any cached content from these platforms']
    .map(
      (item) =>
        `<p style="margin:0 0 6px;font-family:${SANS};font-size:13px;line-height:1.5;color:${inkSoft};">— ${item}</p>`,
    )
    .join('');

  const body = [
    emailHeading('Your data has been deleted'),
    emailText(`Hey ${escapeHtml(data.displayName)},`),
    emailText(
      'Your data deletion request has been processed. All your connected social media account data has been permanently deleted from our systems.',
    ),
    emailPanel(
      [
        emailMetaRow('Confirmation code', escapeHtml(data.confirmationCode)),
        emailMetaRow('Accounts deleted', String(data.deletedAccountsCount)),
        emailMetaRow('Platforms', escapeHtml(platforms)),
      ].join(''),
      { label: 'Deletion summary' },
    ),
    emailPanel(whatWasDeleted, { label: 'What was deleted' }),
    emailText(
      `Your Antwork account and everything else on it were not affected — only the social account connections were removed.`,
    ),
    emailButton(data.statusUrl, 'View deletion status'),
    emailNotice(
      'Deletion is permanent and cannot be undone. To use Antwork with these platforms again, you’ll need to reconnect them.',
      { tone: 'danger' },
    ),
    emailText(
      `Questions? Reply to this email, or write to <a href="mailto:iker.gonzalez@antwork.io" style="color:${ink};">iker.gonzalez@antwork.io</a>.`,
      { last: true },
    ),
    emailSignature(),
  ].join('\n');

  return emailShell({
    preheader: `${data.deletedAccountsCount} account(s) deleted. Confirmation ${data.confirmationCode}.`,
    body,
  });
}

export interface DeletionNotificationInput {
  requestorEmail: string;
  userId: string | null;
  confirmationCode: string;
  accounts: Array<{
    platform: string;
    accountName: string;
    accountHandle: string;
    appScopedUserId?: string;
    accountId: string;
  }>;
}

/**
 * Our own copy. Internal, but HTML: it carries a table of accounts that is
 * unreadable as a paragraph, and it is the email we work from when processing a
 * request by hand.
 */
export function renderDataDeletionNotification(data: DeletionNotificationInput): string {
  const accounts = data.accounts
    .map((account) => {
      const appScopedId = account.appScopedUserId
        ? emailMetaRow('App-scoped user ID', escapeHtml(account.appScopedUserId))
        : '';
      return emailPanel(
        [
          `<p style="margin:0 0 10px;font-family:${SANS};font-size:13px;font-weight:600;color:${ink};">${escapeHtml(getPlatformDisplayName(account.platform))}</p>`,
          emailMetaRow(
            'Account',
            `${escapeHtml(account.accountName)} (@${escapeHtml(account.accountHandle)})`,
          ),
          emailMetaRow('Account ID', escapeHtml(account.accountId)),
          appScopedId,
        ].join(''),
      );
    })
    .join('');

  const body = [
    emailHeading('Data deletion request'),
    emailText('A user has requested deletion of their social media account data.'),
    emailPanel(
      [
        emailMetaRow('Requestor', escapeHtml(data.requestorEmail)),
        data.userId ? emailMetaRow('User ID', escapeHtml(data.userId)) : '',
        emailMetaRow('Confirmation code', escapeHtml(data.confirmationCode)),
        emailMetaRow('Accounts to delete', String(data.accounts.length)),
      ].join(''),
      { label: 'Request' },
    ),
    `<div style="margin:0 0 12px;font-family:${SANS};font-size:13px;font-weight:600;color:${ink};">Connected accounts</div>`,
    accounts,
    emailNotice(
      '<strong style="color:' +
        ink +
        ';font-weight:600;">Action required.</strong> Deletion is not automatic — review and process this request by hand.',
      { tone: 'danger' },
    ),
    emailCode(`node scripts/process-deletion-request.js ${escapeHtml(data.confirmationCode)}`),
    emailText(
      `Or POST to the processing route with an <code style="font-family:ui-monospace,monospace;">x-admin-token</code> header.`,
      { last: true },
    ),
    `<p style="margin:24px 0 0;font-family:${SANS};font-size:12px;color:${inkMuted};">Automated notification from Antwork's data deletion system.</p>`,
  ].join('\n');

  return emailShell({
    preheader: `${data.requestorEmail} — ${data.accounts.length} account(s) to delete.`,
    body,
  });
}
