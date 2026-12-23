import crypto from 'crypto';
import { getAdminDb } from '@/lib/firebase-admin';
import { sendAdminNotice } from '@/lib/admin-notice';
import type { MetaNotice } from '@/lib/meta/signed-request';

/** What a deletion request stores of the user id: enough to recognise it again, never the id. */
export function hashMetaUserId(userId: string): string {
  return crypto.createHash('sha256').update(userId).digest('hex');
}

/** Tell the maintainer a deletion request found nothing, so someone looks for the connection by hand. */
export async function reportUnmatchedDeletion(notice: MetaNotice, confirmationCode: string, newer: number): Promise<void> {
  await sendAdminNotice({
    kind: 'meta_notice_unmatched',
    subject: 'Meta data deletion request matched no connection',
    lines: [
      ['Meta app', notice.apps.join(', ')],
      ['Confirmation code', confirmationCode],
      ['Connections made after the notice', newer],
    ],
    body: 'Nothing was deleted. The connection may store no id for the person (Unified Login). The status page asks them to email.',
  });
}

/**
 * The same for a deauthorize notice. Silent when a deletion request for the
 * same user exists: Meta can send both for one removal, and that request has
 * either deleted the connection or already told the maintainer.
 */
export async function reportUnmatchedDeauthorize(notice: MetaNotice): Promise<void> {
  const requests = await getAdminDb()
    .collection('dataDeletionRequests')
    .where('platformUserIdSha256', '==', hashMetaUserId(notice.userId))
    .limit(1)
    .get();
  if (!requests.empty) return;
  await sendAdminNotice({
    kind: 'meta_notice_unmatched',
    subject: 'Meta deauthorize notice matched no connection',
    lines: [['Meta app', notice.apps.join(', ')]],
    body: 'Nothing was disconnected. The connection may store no id for the person (Unified Login).',
  });
}
