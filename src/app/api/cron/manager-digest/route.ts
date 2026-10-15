import { NextResponse } from 'next/server';
import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyCloudSchedulerRequest } from '@/lib/cron-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { log } from '@/lib/log';
import { pickDigests, recentManagerCampaignIds, type ManagerDraft } from '@/lib/manager/digest';

export const dynamic = 'force-dynamic';

/**
 * Hourly: tells each owner their always-on manager left drafts to review.
 *
 * The manager is a scheduled task in the user's own AI (`src/lib/manager`),
 * so Antwork never sees a run start or end; it only sees the drafts, tagged
 * `campaignId = manager-<date>`. This finds today's and yesterday's, lets
 * `pickDigests` decide who has a finished, unannounced run, emits
 * `manager_drafts_ready` (the PostHog workflow sends the email) and stamps
 * `managerDigestAt` on the user so the same drafts are never announced twice.
 *
 * Reads: one equality query (`campaignId in [...]` + `status == draft`, no
 * composite index needed) plus one user doc per owner with new drafts.
 */
export async function GET() {
  try {
    if (!(await verifyCloudSchedulerRequest())) {
      return NextResponse.json({ error: 'Unauthorized - must be called from Cloud Scheduler' }, { status: 401 });
    }
    const db = getAdminDb();
    const now = Date.now();

    const snap = await db
      .collection('posts')
      .where('campaignId', 'in', recentManagerCampaignIds(now))
      .where('status', '==', 'draft')
      .get();

    const drafts: ManagerDraft[] = [];
    for (const doc of snap.docs) {
      const d = doc.data();
      const created = d.createdAt instanceof Timestamp ? d.createdAt.toMillis() : NaN;
      if (typeof d.ownerId !== 'string' || typeof d.workspaceId !== 'string' || Number.isNaN(created)) continue;
      drafts.push({
        ownerId: d.ownerId,
        workspaceId: d.workspaceId,
        accountId: typeof d.accountId === 'string' ? d.accountId : null,
        createdAt: created,
      });
    }

    const owners = [...new Set(drafts.map((d) => d.ownerId))];
    const userSnaps = owners.length ? await db.getAll(...owners.map((id) => db.collection('users').doc(id))) : [];
    const lastDigestAt = new Map<string, number>();
    for (const u of userSnaps) {
      const at = u.data()?.managerDigestAt;
      if (at instanceof Timestamp) lastDigestAt.set(u.id, at.toMillis());
    }

    const digests = pickDigests(drafts, lastDigestAt, now);
    let sent = 0;
    let failed = 0;
    for (const digest of digests) {
      try {
        // Stamp first: a capture that fails after the stamp loses one email,
        // the other order risks sending it every hour.
        await db.collection('users').doc(digest.ownerId).update({
          managerDigestAt: Timestamp.fromMillis(digest.newestAt),
        });
        await captureServer(digest.ownerId, EVENTS.MANAGER_DRAFTS_READY, {
          workspace_id: digest.workspaceId,
          drafts: digest.count,
          accounts: digest.accounts,
        });
        sent++;
      } catch (error) {
        // error-reporting: log-only — one owner's stamp failing must not stop
        // the rest; the run is counted as failed on the line below.
        log.warn('manager digest failed for owner', { error: error instanceof Error ? error.message : String(error) });
        failed++;
      }
    }

    log.info('cron run completed', {
      event: 'cron_run_completed',
      job: 'manager_digest',
      matched: drafts.length,
      owners: owners.length,
      attempted: digests.length,
      updated: sent,
      failed,
      ...(digests.length > 0 ? { failure_rate_pct: Math.round((failed / digests.length) * 1000) / 10 } : {}),
    });

    return NextResponse.json({ success: true, drafts: drafts.length, digests: digests.length, sent, failed });
  } catch (error) {
    return serverErrorResponse(error, 'api.cron.manager_digest');
  }
}
