/**
 * The two data-deletion emails to the requester: the verification, and the
 * confirmation once it is done. The notification to ourselves is an admin
 * notice now (`src/lib/admin-notice.ts`).
 *
 * They, and the admin notification, were hand-rolled HTML inside `email-service.ts` — a green heading
 * here, a red one there, an amber warning box, a `#FFC700` button in a gold the
 * product no longer uses. They are also the emails a platform reviewer reads
 * when auditing our data-deletion flow, so they are worth looking deliberate.
 *
 * Both carry a plain-text alternative. The verification is useless if the HTML
 * does not render: it exists to deliver a link, and a client that strips markup
 * would otherwise hand the reader a blank message. The confirmation's code is a
 * record the reader keeps.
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
import { surfaceColors } from '@/lib/colors';
import { getPlatformDisplayName } from '@/lib/platform-utils';
import {
  emailCheck,
  emailColumns,
  emailCross,
  emailFacts,
  emailSectionLabel,
  emailSmall,
} from '@/lib/emails/parts';

const { ink, danger } = surfaceColors;

/** The design's green, for the "stays" caption. */
const KEPT = '#2E7D4F';

/**
 * Both are `system` emails from "Antwork" (`EmailService`): band, a hero drawn
 * for each step, no signature. The footer's human line says a reply reaches
 * Iker, which it does: reply-to stays his.
 */
const VERIFY = {
  subject: 'Confirm your data deletion request',
  preheader: 'Confirm the request to delete your connected social accounts.',
  eyebrow: 'Data deletion · Step 1 of 2',
  title: 'Confirm your data deletion request',
  lead: (name: string) =>
    `Hey ${name}, we received a request to delete your social media data from Antwork. Nothing is deleted until you confirm.`,
  deleted: 'Deleted for good',
  deletedItems: ['All your connected accounts', 'Their access tokens', 'Cached content from those platforms'],
  stays: 'Stays',
  staysItems: ['Your Antwork account, still active'],
  button: 'Confirm deletion request',
  expires: 'This link expires in 24 hours. If you didn’t request this, ignore this email: nothing will be deleted.',
  human: 'Questions about your data? Reply to this email. It goes to Iker, who reads every one.',
  reason: 'You get this because someone asked to delete the social data linked to this address on antwork.io.',
};

export interface DeletionVerificationContent {
  subject: string;
  html: string;
  text: string;
}

export function renderDataDeletionVerification(
  displayName: string,
  verificationLink: string,
): DeletionVerificationContent {
  const c = VERIFY;
  const body = [
    emailEyebrow(c.eyebrow),
    emailHeading(c.title),
    emailText(c.lead(escapeHtml(displayName))),
    emailPanel(
      emailColumns(
        emailSectionLabel(c.deleted, danger) + c.deletedItems.map((i) => emailCross(i)).join(''),
        emailSectionLabel(c.stays, KEPT) + c.staysItems.map((i) => emailCheck(i)).join(''),
      ).replace('margin:0 0 24px;', 'margin:0;'),
    ),
    emailButton(verificationLink, c.button),
    emailSmall(c.expires),
  ].join('\n');

  return {
    subject: c.subject,
    html: emailShell({
      preheader: c.preheader,
      body,
      kind: 'system',
      hero: emailHero('data-deletion-verify', 'Your connected accounts, waiting for you to confirm their deletion'),
      human: c.human,
      reason: c.reason,
    }),
    text: [
      c.title,
      '',
      c.lead(displayName),
      '',
      `${c.deleted}: ${c.deletedItems.join(', ')}.`,
      `${c.stays}: ${c.staysItems.join(', ')}.`,
      '',
      'If you requested this, confirm here:',
      '',
      `→ ${verificationLink}`,
      '',
      c.expires,
      '',
      c.human,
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

/** The confirmation's subject, for `EmailService`. */
export const DATA_DELETION_DONE_SUBJECT = 'Your data deletion request is complete';

const DONE = {
  subject: DATA_DELETION_DONE_SUBJECT,
  preheader: (n: number, code: string) => `${n === 1 ? '1 account' : `${n} accounts`} deleted. Confirmation ${code}.`,
  eyebrow: 'Data deletion · Done',
  title: 'Your data has been deleted',
  lead: (name: string) =>
    `Hey ${name}, your data deletion request has been processed. All your connected social media account data has been permanently deleted from our systems.`,
  summary: 'Deletion summary',
  code: 'Confirmation code',
  accounts: 'Accounts deleted',
  platforms: 'Platforms',
  none: 'None',
  what: 'What was deleted',
  whatItems: [
    'All stored social account connections',
    'Authentication tokens and access tokens',
    'Any cached content from these platforms',
  ],
  unaffected:
    'Your Antwork account and everything else on it were not affected: only the social account connections were removed.',
  button: 'View deletion status',
  permanent:
    'Deletion is permanent and cannot be undone. To use Antwork with these platforms again, you’ll need to reconnect them.',
  human: (link: string) => `Questions? Reply to this email, or write to ${link}.`,
  reason: 'You get this because you confirmed a data deletion request on antwork.io.',
};

const ADDRESS = 'iker.gonzalez@antwork.io';

/** "LinkedIn, TikTok", or "None". */
function platformsLine(platforms: string[]): string {
  // `getPlatformDisplayName`, not a capitalize: the old inline version rendered
  // "Linkedin" and "Tiktok" in the one email a user keeps as a record.
  return platforms.length > 0 ? platforms.map(getPlatformDisplayName).join(', ') : DONE.none;
}

export function renderDataDeletionConfirmation(data: DeletionConfirmationInput): string {
  const c = DONE;
  const body = [
    emailEyebrow(c.eyebrow),
    emailHeading(c.title),
    emailText(c.lead(escapeHtml(data.displayName))),
    emailPanel(
      emailFacts([
        [c.code, `<span style="font-family:ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;font-size:12.5px;">${escapeHtml(data.confirmationCode)}</span>`],
        [c.accounts, String(data.deletedAccountsCount)],
        [c.platforms, escapeHtml(platformsLine(data.deletedPlatforms))],
      ]),
      { label: c.summary },
    ),
    // The connections, tokens and cache it removed are in the plain-text part;
    // in the HTML the lead and the summary already say it.
    emailText(`${c.unaffected} ${c.permanent}`),
    emailButton(data.statusUrl, c.button),
  ].join('\n');

  return emailShell({
    preheader: c.preheader(data.deletedAccountsCount, data.confirmationCode),
    body,
    kind: 'system',
    hero: emailHero('data-deletion-done', 'A deletion receipt stamped deleted'),
    human: c.human(`<a href="mailto:${ADDRESS}" style="color:${ink};">${ADDRESS}</a>`),
    reason: c.reason,
  });
}

/** The plain-text twin of {@link renderDataDeletionConfirmation}: the code is the record a reader keeps. */
export function renderDataDeletionConfirmationText(data: DeletionConfirmationInput): string {
  const c = DONE;
  return [
    c.title,
    '',
    c.lead(data.displayName),
    '',
    `${c.code}: ${data.confirmationCode}`,
    `${c.accounts}: ${data.deletedAccountsCount}`,
    `${c.platforms}: ${platformsLine(data.deletedPlatforms)}`,
    '',
    `${c.what}:`,
    ...c.whatItems.map((i) => `- ${i}`),
    '',
    c.unaffected,
    '',
    `${c.button}: ${data.statusUrl}`,
    '',
    c.permanent,
    '',
    c.human(ADDRESS),
  ].join('\n');
}
