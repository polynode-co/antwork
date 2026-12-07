import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';

/**
 * Where the AI-report loop keeps its state, behind one small interface so the
 * filing and the fix sweep can be tested without Firestore.
 *
 * - `ai_issue_reports/{reference}`: one document per report filed in the
 *   tracker: who reported it, in which tracker issue, and whether the reporter
 *   still waits for the "fixed" email (`fixPending`).
 * - `ai_issue_report_quota/{YYYY-MM-DD}`: the day's GitHub writes, overall
 *   and per user, claimed in a transaction so every instance shares one count.
 */

export const USER_DAILY_FILINGS = 5;
export const GLOBAL_DAILY_FILINGS = 50;

export type QuotaAnswer = 'ok' | 'user_limit' | 'global_limit';

export interface FiledReport {
  reference: string;
  userId: string;
  issueNumber: number;
  groupKey: string;
  workspaceId: string | null;
  reportedAt: number;
}

export interface PendingFix {
  reference: string;
  userId: string;
  issueNumber: number;
  reportedAt: number;
}

export type FixOutcome = 'fixed_notified' | 'closed_not_fixed' | 'no_release_found';

export interface ReportStore {
  /** Claims one GitHub write for `userId` today, or says which limit is reached. */
  reserve(userId: string, now: number): Promise<QuotaAnswer>;
  save(report: FiledReport): Promise<void>;
  /** Reports already filed in this tracker issue. */
  countForIssue(issueNumber: number): Promise<number>;
  pendingFixes(limit: number): Promise<PendingFix[]>;
  resolve(references: string[], outcome: FixOutcome, now: number): Promise<void>;
}

const REPORTS = 'ai_issue_reports';
const QUOTA = 'ai_issue_report_quota';

export function quotaDay(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

/** The day's counts so far, and whether `userId` may file one more. */
export function checkQuota(day: { total?: number; users?: Record<string, number> } | undefined, userId: string): QuotaAnswer {
  if ((day?.users?.[userId] ?? 0) >= USER_DAILY_FILINGS) return 'user_limit';
  if ((day?.total ?? 0) >= GLOBAL_DAILY_FILINGS) return 'global_limit';
  return 'ok';
}

export const firestoreReportStore: ReportStore = {
  async reserve(userId, now) {
    const db = getAdminDb();
    const ref = db.collection(QUOTA).doc(quotaDay(now));
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const answer = checkQuota(snap.exists ? (snap.data() as Parameters<typeof checkQuota>[0]) : undefined, userId);
      if (answer !== 'ok') return answer;
      tx.set(
        ref,
        { total: FieldValue.increment(1), users: { [userId]: FieldValue.increment(1) }, updatedAt: Timestamp.fromMillis(now) },
        { merge: true },
      );
      return 'ok' as const;
    });
  },

  async save(report) {
    await getAdminDb()
      .collection(REPORTS)
      .doc(report.reference)
      .set({
        userId: report.userId,
        issueNumber: report.issueNumber,
        groupKey: report.groupKey,
        workspaceId: report.workspaceId,
        reportedAt: Timestamp.fromMillis(report.reportedAt),
        fixPending: true,
      });
  },

  async countForIssue(issueNumber) {
    const snap = await getAdminDb().collection(REPORTS).where('issueNumber', '==', issueNumber).count().get();
    return snap.data().count;
  },

  async pendingFixes(limit) {
    const snap = await getAdminDb().collection(REPORTS).where('fixPending', '==', true).limit(limit).get();
    return snap.docs.map((d) => {
      const data = d.data() as { userId: string; issueNumber: number; reportedAt?: Timestamp };
      return {
        reference: d.id,
        userId: data.userId,
        issueNumber: data.issueNumber,
        reportedAt: data.reportedAt?.toMillis?.() ?? 0,
      };
    });
  },

  async resolve(references, outcome, now) {
    const db = getAdminDb();
    const batch = db.batch();
    for (const reference of references) {
      batch.update(db.collection(REPORTS).doc(reference), {
        fixPending: false,
        fixOutcome: outcome,
        resolvedAt: Timestamp.fromMillis(now),
      });
    }
    await batch.commit();
  },
};
