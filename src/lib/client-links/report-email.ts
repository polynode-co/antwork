import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { hasFeature } from '@/lib/billing/agency-features';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { createTranslator, getMessages } from '@/lib/translations';
import { EmailService } from '@/services/email-service';
import { CLIENT_LINKS, clientLinkUrl, isLiveLink, openClientLinkToken, type ClientLinkRecord } from './client-links';
import { workspaceIdentity } from './review';
import { loadClientReport, reportPreparedBy } from './report-data';
import { monthKeyAt, previousMonthKey, type MonthKey } from './report';

/**
 * "Your October report from Nighthawk Pizza": on the 1st, every client link
 * with the `report` scope and an email gets last month's report
 * (`api/cron/client-reports`, Cloud Scheduler `0 8 1 * *` Europe/Madrid).
 *
 * Which month: the one before the run's date in Europe/Madrid, the job's own
 * zone, so every workspace gets the same month whatever its zone. Each
 * report's numbers still use the workspace's zone for the month's edges.
 *
 * Idempotent per link and month: `lastReportSentMonth` is claimed in a
 * transaction before the send, so a retried or doubled run never sends
 * twice; a send that fails gives the claim back, so Cloud Scheduler's retry
 * can try again. Only while the owner's plan has client links and reports.
 * A month with nothing published sends nothing: a report of zeros is not one
 * an agency wants in its client's inbox.
 */

export const REPORT_EMAIL_ZONE = 'Europe/Madrid';

/** The month the run on `now` reports on. */
export function reportEmailMonth(now: number): MonthKey {
  return previousMonthKey(monthKeyAt(now, REPORT_EMAIL_ZONE));
}

/**
 * Claim this link's report for `month`. True when the caller may send: the
 * link is live, has an email and the report scope, and was not sent this
 * month's report already. `previous` is what to put back if the send fails.
 */
export async function claimReportSlot(
  linkId: string,
  month: MonthKey,
  now = Date.now()
): Promise<{ claimed: boolean; previous: string | null }> {
  const db = getAdminDb();
  const ref = db.collection(CLIENT_LINKS).doc(linkId);
  return db.runTransaction(async (tx) => {
    const link = (await tx.get(ref)).data() as ClientLinkRecord | undefined;
    if (!link || !isLiveLink(link, now) || !link.clientEmail || !link.scopes?.includes('report')) {
      return { claimed: false, previous: null };
    }
    if (link.lastReportSentMonth === month) return { claimed: false, previous: null };
    const previous = link.lastReportSentMonth ?? null;
    tx.update(ref, { lastReportSentMonth: month, lastReportSentAt: Timestamp.fromMillis(now) });
    return { claimed: true, previous };
  });
}

/** Give a claim back after a failed send, unless something else has moved it since. */
export async function releaseReportSlot(linkId: string, month: MonthKey, previous: string | null): Promise<void> {
  const db = getAdminDb();
  const ref = db.collection(CLIENT_LINKS).doc(linkId);
  await db.runTransaction(async (tx) => {
    const link = (await tx.get(ref)).data() as ClientLinkRecord | undefined;
    if (link?.lastReportSentMonth === month) tx.update(ref, { lastReportSentMonth: previous });
  });
}

export interface ClientReportRun {
  month: MonthKey;
  /** Links that were due a report this run (live, an email, not sent yet, a month with posts). */
  attempted: number;
  sent: number;
  failed: number;
  /** Links already sent this month's report: a retried run. */
  alreadySent: number;
  /** Links whose workspace published nothing in the month. */
  skippedEmpty: number;
}

function monthLabel(month: MonthKey, locale: 'en' | 'es'): string {
  const [y, m] = month.split('-').map(Number);
  return new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, 15)));
}

export async function sendMonthlyClientReports(now = Date.now()): Promise<ClientReportRun> {
  const month = reportEmailMonth(now);
  const run: ClientReportRun = { month, attempted: 0, sent: 0, failed: 0, alreadySent: 0, skippedEmpty: 0 };
  const db = getAdminDb();

  const snap = await db.collection(CLIENT_LINKS).where('scopes', 'array-contains', 'report').get();
  const byWorkspace = new Map<string, Array<{ id: string; link: ClientLinkRecord }>>();
  for (const doc of snap.docs) {
    const link = doc.data() as ClientLinkRecord;
    if (!isLiveLink(link, now) || !link.clientEmail) continue;
    if (link.lastReportSentMonth === month) {
      run.alreadySent += 1;
      continue;
    }
    const list = byWorkspace.get(link.workspaceId) ?? [];
    list.push({ id: doc.id, link });
    byWorkspace.set(link.workspaceId, list);
  }

  for (const [workspaceId, links] of byWorkspace) {
    let handled = 0;
    try {
      const data = (await db.collection('workspaces').doc(workspaceId).get()).data();
      if (!data || data.isActive === false || data.deletedAt) continue;
      const ownerId = typeof data.ownerId === 'string' ? data.ownerId : '';
      if (!(await hasFeature(ownerId, 'clientLinks')) || !(await hasFeature(ownerId, 'reports'))) continue;

      const workspace = workspaceIdentity(data);
      const report = await loadClientReport(workspaceId, month, workspace.timezone, now);
      if (report.posts.value === 0) {
        run.skippedEmpty += links.length;
        continue;
      }
      const preparedByName = await reportPreparedBy(ownerId);

      for (const { id, link } of links) {
        handled += 1;
        const claim = await claimReportSlot(id, month, now);
        if (!claim.claimed) {
          run.alreadySent += 1;
          continue;
        }
        run.attempted += 1;
        const locale = link.locale === 'es' ? 'es' : 'en';
        try {
          const token = openClientLinkToken(link.tokenCipher);
          if (!token) throw new Error('client link token does not open');
          const t = createTranslator(getMessages(locale), 'clientLink.report');
          await EmailService.sendClientReport(link.clientEmail as string, {
            workspaceName: workspace.name,
            preparedByName,
            monthName: monthLabel(month, locale),
            posts: report.posts.value,
            views:
              report.views.value !== null && report.views.basis
                ? { value: report.views.value, label: t(`unit.${report.views.basis}`) }
                : null,
            engagements: report.engagements.value,
            reportUrl: `${clientLinkUrl(token, locale)}/report?month=${month}`,
            locale,
          });
          run.sent += 1;
          await captureServer(ownerId, EVENTS.CLIENT_REPORT_EMAIL_SENT, {
            workspace_id: workspaceId,
            client_link_id: id,
            month,
            posts_published: report.posts.value,
          });
        } catch (error) {
          // error-reporting: log-only — a refused send is Resend's answer;
          // the claim goes back so the scheduler's retry sends it. A run
          // that sends nothing at all is escalated by the cron route.
          console.error('[client-reports] report email not sent', { workspaceId, linkId: id, error });
          run.failed += 1;
          await releaseReportSlot(id, month, claim.previous);
        }
      }
    } catch (error) {
      // error-reporting: log-only — one workspace's read failing must not
      // stop the others; its links count as failed and the run's outcome
      // (and the no-progress escalation) carries it.
      console.error('[client-reports] workspace report failed', { workspaceId, error });
      run.attempted += links.length - handled;
      run.failed += links.length - handled;
    }
  }

  return run;
}
