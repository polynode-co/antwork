import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';

/**
 * A heads-up to Iker: a new signup, a held signup, a data deletion request, a
 * Meta notice that matched no connection, a testimonial waiting for approval, an AI client's report of a defect.
 *
 * These went out through Resend. They are now one `admin_notice` event, which
 * the PostHog workflow "Admin notices" turns into an email to
 * iker.gonzalez@antwork.io, so every email about the product comes from one
 * tool. The copy is the generic `admin-notice` lifecycle email
 * (`src/lib/emails/lifecycle/admin-notice.ts`): a subject, label/value lines
 * and an optional preformatted body, all from the event.
 *
 * Only for notices nobody waits on. A send the caller must know succeeded (an
 * invite, a deletion verification, the contact form) stays in `EmailService`:
 * a workflow acknowledges acceptance, not delivery.
 *
 * Captured on one fixed distinct id with person processing off, so the notices
 * create no PostHog person and never reach a person-triggered workflow. Never
 * throws, like `captureServer`. Workflows exist only in prd, so dev sends none.
 */
const ADMIN_NOTICE_DISTINCT_ID = 'antwork-admin-notices';

export type AdminNoticeKind =
  | 'new_user'
  | 'signup_held'
  | 'data_deletion_requested'
  | 'meta_notice_unmatched'
  | 'testimonial_submitted'
  | 'mcp_issue_reported'
  | 'partner_application';

export async function sendAdminNotice(notice: {
  kind: AdminNoticeKind;
  subject: string;
  lines: Array<[label: string, value: string | number | null | undefined]>;
  /** Shown preformatted under the lines: a testimonial's text, a command to run. */
  body?: string;
}): Promise<void> {
  const env = process.env.NEXT_PUBLIC_ENV || 'dev';
  await captureServer(ADMIN_NOTICE_DISTINCT_ID, EVENTS.ADMIN_NOTICE, {
    kind: notice.kind,
    subject: env === 'prd' ? notice.subject : `${notice.subject} (${env})`,
    lines: notice.lines.map(([label, value]) => ({ label, value: value == null || value === '' ? '—' : String(value) })),
    ...(notice.body ? { body: notice.body } : {}),
    $process_person_profile: false,
  });
}
