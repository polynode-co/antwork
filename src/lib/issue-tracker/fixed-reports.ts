import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { emailDates } from '@/lib/emails/email-dates';
import { log } from '@/lib/log';
import {
  getIssue,
  getPull,
  listIssueComments,
  listIssueTimeline,
  listReleaseTags,
  refContains,
  trackerConfig,
  type TrackerConfig,
} from './github';
import { trackerReference } from './file-report';
import { firestoreReportStore, type PendingFix, type ReportStore } from './store';

/**
 * The closed loop of `report_issue`: once the tracker issue a report went into
 * is closed as fixed and the fix is live, every reporter hears so, once.
 *
 * "Live" means a `prd-*` tag of the code repository contains the merge commit
 * of the pull request that closed the issue. That pull request is found two
 * ways, because GitHub does not close an issue from another repository: the
 * issue's timeline (a merged pull request in the code repository that
 * references it) and its comments (a link to one, as in "Merged in <url>").
 *
 * Each reporter gets one `issue_report_fixed` event, however many times they
 * reported the problem; the PostHog workflow turns it into the email
 * (`src/lib/emails/lifecycle/issue-report-fixed.ts`), in the person's language
 * and honouring their opt-out. Reports are marked resolved before the event
 * goes out, so a retry can lose an email but never send one twice.
 *
 * Issues closed as not planned or duplicate resolve without an email. One
 * closed as completed with no merged pull request to find waits a week for
 * one to be linked, then resolves without an email.
 */

const BATCH = 500;
const NO_PR_GRACE_MS = 7 * 24 * 60 * 60 * 1000;

export interface FixSweepResult {
  pending: number;
  issuesChecked: number;
  notified: number;
  resolvedWithoutEmail: number;
  waiting: number;
  skipped?: 'unconfigured';
}

export interface FixSweepDeps {
  config?: TrackerConfig | null;
  store?: ReportStore;
  now?: number;
}

/** Pull request numbers in the code repository that a comment links to. */
export function linkedPullNumbers(text: string, codeRepo: string): number[] {
  const escaped = codeRepo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`https://github\\.com/${escaped}/pull/(\\d+)`, 'gi');
  return [...text.matchAll(re)].map((m) => Number(m[1]));
}

/** The merge commit of the most recently merged pull request that closed `issueNumber`, if any. */
async function closingMergeCommit(config: TrackerConfig, issueNumber: number): Promise<string | null> {
  const [timeline, comments] = await Promise.all([
    listIssueTimeline(config, issueNumber),
    listIssueComments(config, issueNumber),
  ]);
  const numbers = new Set<number>();
  for (const event of timeline) {
    const source = event.source?.issue;
    if (event.event !== 'cross-referenced' || !source?.pull_request) continue;
    if (source.repository?.full_name?.toLowerCase() !== config.codeRepo.toLowerCase()) continue;
    numbers.add(source.number);
  }
  for (const comment of comments) {
    for (const n of linkedPullNumbers(comment.body ?? '', config.codeRepo)) numbers.add(n);
  }
  const pulls = await Promise.all([...numbers].map((n) => getPull(config, n)));
  const merged = pulls
    .filter((p) => p.merged_at && p.merge_commit_sha)
    .sort((a, b) => Date.parse(b.merged_at!) - Date.parse(a.merged_at!));
  return merged[0]?.merge_commit_sha ?? null;
}

export async function notifyFixedReports(deps: FixSweepDeps = {}): Promise<FixSweepResult> {
  const result: FixSweepResult = { pending: 0, issuesChecked: 0, notified: 0, resolvedWithoutEmail: 0, waiting: 0 };
  const config = deps.config === undefined ? trackerConfig() : deps.config;
  if (!config) return { ...result, skipped: 'unconfigured' };
  const store = deps.store ?? firestoreReportStore;
  const now = deps.now ?? Date.now();

  const pending = await store.pendingFixes(BATCH);
  result.pending = pending.length;
  const byIssue = new Map<number, PendingFix[]>();
  for (const report of pending) {
    byIssue.set(report.issueNumber, [...(byIssue.get(report.issueNumber) ?? []), report]);
  }

  let newestRelease: string | null | undefined;
  const release = async () => {
    if (newestRelease === undefined) newestRelease = (await listReleaseTags(config))[0] ?? null;
    return newestRelease;
  };

  for (const [issueNumber, reports] of byIssue) {
    result.issuesChecked += 1;
    const references = reports.map((r) => r.reference);
    try {
      const issue = await getIssue(config, issueNumber);
      if (issue.state !== 'closed') {
        result.waiting += reports.length;
        continue;
      }
      if (issue.state_reason !== 'completed') {
        await store.resolve(references, 'closed_not_fixed', now);
        result.resolvedWithoutEmail += reports.length;
        continue;
      }
      const sha = await closingMergeCommit(config, issueNumber);
      if (!sha) {
        const closedAt = issue.closed_at ? Date.parse(issue.closed_at) : now;
        if (now - closedAt > NO_PR_GRACE_MS) {
          await store.resolve(references, 'no_release_found', now);
          result.resolvedWithoutEmail += reports.length;
        } else {
          result.waiting += reports.length;
        }
        continue;
      }
      const tag = await release();
      if (!tag || !(await refContains(config, tag, sha))) {
        result.waiting += reports.length;
        continue;
      }

      // Resolved first: a failure after this loses an email, never doubles one.
      await store.resolve(references, 'fixed_notified', now);
      const byUser = new Map<string, PendingFix[]>();
      for (const report of reports) byUser.set(report.userId, [...(byUser.get(report.userId) ?? []), report]);
      for (const [userId, mine] of byUser) {
        const first = Math.min(...mine.map((r) => r.reportedAt || now));
        await captureServer(userId, EVENTS.ISSUE_REPORT_FIXED, {
          reference: trackerReference(issueNumber),
          reports: mine.length,
          release: tag,
          ...emailDates('reported_on', first, now),
        });
        result.notified += 1;
      }
    } catch (error) {
      // error-reporting: log-only — GitHub or Firestore failed for one issue; it stays pending and the next run retries it.
      log.warn('issue report fix check failed', {
        scope: 'issue_reports.fix_sweep',
        issue: issueNumber,
        error: error instanceof Error ? error.message : String(error),
      });
      result.waiting += reports.length;
    }
  }
  return result;
}
