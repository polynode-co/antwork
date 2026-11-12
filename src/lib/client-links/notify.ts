import { Timestamp } from 'firebase-admin/firestore';
import { getAdminAuth, getAdminDb } from '@/lib/firebase-admin';
import { hasFeature } from '@/lib/billing/agency-features';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { EmailService } from '@/services/email-service';
import {
  CLIENT_LINKS,
  clientLinkUrl,
  isLiveLink,
  openClientLinkToken,
  type ClientLinkRecord,
} from './client-links';

/**
 * "N posts waiting for your approval", to each client with a link and an
 * email, when a post in their workspace is held for approval
 * (`approval-gate.ts` → `holdForApproval`).
 *
 * At most once an hour per link (`NOTIFY_INTERVAL_MS`): a campaign held on
 * five accounts sends one email, not five. The slot is claimed in a
 * transaction before the send, so two holds racing on two instances cannot
 * both send.
 *
 * Best effort. The hold has already been written when this runs, and a
 * failure here must not undo or fail it, so `notifyClientsOfPendingPosts`
 * never throws: an email that did not go is a log line (CLAUDE.md, error
 * tiers: "we know what this is and it recovers", the next hold tries again).
 */

export const NOTIFY_INTERVAL_MS = 60 * 60_000;

/**
 * Claim this link's hourly slot. True when the caller may send: the link is
 * live, can review, has an email, and was not emailed in the last hour.
 */
export async function claimNotifySlot(linkId: string, now = Date.now()): Promise<boolean> {
  const db = getAdminDb();
  const ref = db.collection(CLIENT_LINKS).doc(linkId);
  return db.runTransaction(async (tx) => {
    const link = (await tx.get(ref)).data() as ClientLinkRecord | undefined;
    if (!link || !isLiveLink(link, now) || !link.clientEmail || !link.scopes?.includes('review')) return false;
    if (link.lastNotifiedAt && now - link.lastNotifiedAt.toMillis() < NOTIFY_INTERVAL_MS) return false;
    tx.update(ref, { lastNotifiedAt: Timestamp.fromMillis(now) });
    return true;
  });
}

export async function notifyClientsOfPendingPosts(workspaceId: string, now = Date.now()): Promise<number> {
  try {
    const db = getAdminDb();
    const links = await db.collection(CLIENT_LINKS).where('workspaceId', '==', workspaceId).get();
    const candidates = links.docs.filter((d) => {
      const link = d.data() as ClientLinkRecord;
      return isLiveLink(link, now) && !!link.clientEmail && link.scopes?.includes('review');
    });
    if (candidates.length === 0) return 0;

    const workspace = (await db.collection('workspaces').doc(workspaceId).get()).data() ?? {};
    const ownerId = typeof workspace.ownerId === 'string' ? workspace.ownerId : '';
    if (!(await hasFeature(ownerId, 'clientLinks'))) return 0;
    const pending = await db
      .collection('posts')
      .where('workspaceId', '==', workspaceId)
      .where('status', '==', 'pending_approval')
      .count()
      .get();
    const count = Math.max(1, pending.data().count);
    const workspaceName = typeof workspace.name === 'string' && workspace.name ? workspace.name : 'Antwork';

    let sent = 0;
    for (const doc of candidates) {
      const link = doc.data() as ClientLinkRecord;
      if (!(await claimNotifySlot(doc.id, now))) continue;
      const token = openClientLinkToken(link.tokenCipher);
      if (!token) continue;
      let sharedByName = '';
      // The client's reply goes to whoever shared the link, not to Antwork.
      let replyTo: string | undefined;
      try {
        const creator = await getAdminAuth().getUser(link.createdBy);
        sharedByName = creator.displayName || '';
        replyTo = creator.email || undefined;
      } catch {
        // error-reporting: log-only — the email words itself without a name.
        sharedByName = '';
      }
      try {
        await EmailService.sendClientApprovalRequest(link.clientEmail as string, {
          workspaceName,
          sharedByName,
          count,
          reviewUrl: clientLinkUrl(token, link.locale),
          locale: link.locale === 'es' ? 'es' : 'en',
          ...(replyTo ? { replyTo } : {}),
        });
        sent += 1;
        await captureServer(ownerId, EVENTS.CLIENT_APPROVAL_EMAIL_SENT, {
          workspace_id: workspaceId,
          client_link_id: doc.id,
          pending_count: count,
        });
      } catch (error) {
        // error-reporting: log-only — a refused send is Resend's answer, and
        // the next post held in this workspace after the hour tries again.
        console.error('[client-links] approval email not sent', { workspaceId, linkId: doc.id, error });
      }
    }
    return sent;
  } catch (error) {
    // error-reporting: log-only — best effort beside a hold that already
    // succeeded; the client still sees the post when they open their link.
    console.error('[client-links] notifying clients failed', { workspaceId, error });
    return 0;
  }
}
