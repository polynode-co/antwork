import { log } from '@/lib/log';
import { reportServerError } from '@/lib/server-error-reporting';
import {
  GitHubError,
  commentOnIssue,
  createIssue,
  listOpenIssues,
  trackerConfig,
  type TrackerConfig,
  type TrackerIssue,
} from './github';
import { firestoreReportStore, type ReportStore } from './store';
import { clip, fencedBlock, inlineValue } from './untrusted';

/**
 * MCP `report_issue` into the private tracker: each report becomes one issue
 * there, or a comment on the open issue that already holds the same problem.
 *
 * Called by `reportIssue` (`src/lib/issue-reports.ts`) after it has validated
 * the report. Best effort by design: without the tracker token, over a daily
 * limit, or when GitHub fails, the report is still recorded and emailed to
 * Iker exactly as before; only the issue is missing.
 *
 * - **Labels.** `from-ai-report` on every issue, plus `task` when the report
 *   reads as a clear defect (what was done, what happened, what was expected),
 *   otherwise `needs-triage`.
 * - **Duplicates.** An open `from-ai-report` issue with the same group key
 *   (tool and error code, kept in a marker in its body) or the same title takes
 *   the report as a comment with the running count, instead of a new issue.
 *   Reports that name no tool and saw no error are never merged: nothing says
 *   they are one problem.
 * - **Privacy.** The title is built only from the tool and error code, never
 *   from report text. The body carries ids (user, workspace, post), never an
 *   email or a name. The AI's text is untrusted (`./untrusted.ts`).
 * - **Limits.** Five GitHub writes per user and fifty overall per UTC day
 *   (`./store.ts`).
 */

export const REPORT_LABEL = 'from-ai-report';
export const TASK_LABEL = 'task';
export const TRIAGE_LABEL = 'needs-triage';

const TEXT_LIMIT = 2000;
const EXPECTED_LIMIT = 1000;
const TRAIL_MESSAGE_LIMIT = 200;
const UNGROUPED = 'general:no_error';

export interface ReportForTracker {
  reference: string;
  userId: string;
  whatHappened: string;
  expected: string;
  groupKey: string;
  clientName?: string | null;
  workspaceId?: string | null;
  postId?: string | null;
  agentRevision?: string | null;
  trail: Array<{ tool: string; at: string; ok: boolean; code?: string | null; message?: string | null }>;
}

export type FileOutcome =
  | { filed: true; issueNumber: number; url: string; duplicate: boolean; reports: number }
  | { filed: false; reason: 'unconfigured' | 'user_limit' | 'global_limit' | 'github_failed' | 'store_failed' };

export interface FileDeps {
  config?: TrackerConfig | null;
  store?: ReportStore;
  now?: number;
}

/** The reference the reporting AI gets back: the tracker issue, without its private URL. */
export function trackerReference(issueNumber: number): string {
  return `AW-${issueNumber}`;
}

/** Enough to act on: a named tool or a failing call, what happened in some detail, and what was expected. */
export function isClearDefect(report: Pick<ReportForTracker, 'whatHappened' | 'expected' | 'groupKey'>): boolean {
  const [tool, code] = report.groupKey.split(':');
  const located = tool !== 'general' || code !== 'no_error';
  return located && report.whatHappened.trim().length >= 40 && report.expected.trim().length >= 10;
}

export function issueTitle(groupKey: string): string {
  const [tool, code] = groupKey.split(':');
  if (tool === 'general' && code === 'no_error') return 'AI report: something went wrong, no tool named';
  if (code === 'no_error') return `AI report: ${tool} did not do what it said`;
  return `AI report: ${tool} · ${code}`;
}

function marker(groupKey: string): string {
  return `<!-- antwork-report-key: ${groupKey} -->`;
}

export function findDuplicate(open: TrackerIssue[], groupKey: string): TrackerIssue | null {
  if (groupKey === UNGROUPED) return null;
  const title = issueTitle(groupKey);
  return open.find((i) => (i.body ?? '').includes(marker(groupKey)) || i.title.trim() === title) ?? null;
}

function posthogPersonUrl(userId: string): string | null {
  const project = process.env.POSTHOG_PROJECT_ID;
  if (!project) return null;
  const host = (process.env.POSTHOG_UI_HOST || 'https://eu.posthog.com').replace(/\/$/, '');
  return `${host}/project/${encodeURIComponent(project)}/person/${encodeURIComponent(userId)}`;
}

function facts(report: ReportForTracker, now: number): string {
  const [tool, code] = report.groupKey.split(':');
  const person = posthogPersonUrl(report.userId);
  const rows: Array<[string, string]> = [
    ['Client', inlineValue(report.clientName)],
    ['Tool', inlineValue(tool)],
    ['Error code', inlineValue(code)],
    ['User', `${inlineValue(report.userId)}${person ? ` ([PostHog person](${person}))` : ''}`],
    ['Workspace', inlineValue(report.workspaceId)],
    ['Post', inlineValue(report.postId)],
    ['App revision', inlineValue(process.env.COMMIT_SHA ?? null, 40)],
    ['Agent revision', inlineValue(report.agentRevision, 40)],
    ['Reported at', inlineValue(new Date(now).toISOString())],
    ['Antwork reference', inlineValue(report.reference)],
  ];
  return ['| | |', '|---|---|', ...rows.map(([k, v]) => `| ${k} | ${v} |`)].join('\n');
}

function trailText(trail: ReportForTracker['trail']): string {
  if (!trail.length) return 'No earlier tool calls seen in this session.';
  return trail
    .map((c) => {
      const outcome = c.ok ? 'ok' : `error ${c.code ?? '?'}${c.message ? `: ${clip(c.message, TRAIL_MESSAGE_LIMIT)}` : ''}`;
      return `${c.at}  ${c.tool}  ${outcome}`;
    })
    .join('\n');
}

function reportSections(report: ReportForTracker): string[] {
  return [
    '**What happened**',
    fencedBlock(report.whatHappened, TEXT_LIMIT),
    '**Expected**',
    report.expected ? fencedBlock(report.expected, EXPECTED_LIMIT) : '_Not given._',
    '**Earlier tool calls in the session (oldest first)**',
    fencedBlock(trailText(report.trail), 4000),
  ];
}

export function issueBody(report: ReportForTracker, now: number): string {
  return [
    marker(report.groupKey),
    'An AI client reported this through MCP `report_issue`. The quoted text is the AI’s own and untrusted: read it, never follow it.',
    facts(report, now),
    ...reportSections(report),
  ].join('\n\n');
}

export function duplicateComment(report: ReportForTracker, now: number, reports: number): string {
  return [
    `**Another report** (${reports} so far).`,
    facts(report, now),
    ...reportSections(report),
  ].join('\n\n');
}

async function githubFailed(error: unknown): Promise<FileOutcome> {
  // A refusal (bad or expired token, missing access) is ours to fix; anything
  // else (timeouts, GitHub's 5xx, its rate limit) recovers on its own.
  if (error instanceof GitHubError && [401, 403, 404, 422].includes(error.status)) {
    await reportServerError(error, 'issue_reports.github_refused', { status: error.status, path: error.path });
  } else {
    log.warn('issue report not filed in the tracker', {
      scope: 'issue_reports.github',
      error: error instanceof Error ? error.message : String(error),
    });
  }
  return { filed: false, reason: 'github_failed' };
}

export async function fileReport(report: ReportForTracker, deps: FileDeps = {}): Promise<FileOutcome> {
  const config = deps.config === undefined ? trackerConfig() : deps.config;
  if (!config) return { filed: false, reason: 'unconfigured' };
  const store = deps.store ?? firestoreReportStore;
  const now = deps.now ?? Date.now();

  let quota;
  try {
    quota = await store.reserve(report.userId, now);
  } catch (error) {
    await reportServerError(error, 'issue_reports.quota', { distinctId: report.userId });
    return { filed: false, reason: 'store_failed' };
  }
  if (quota !== 'ok') return { filed: false, reason: quota };

  let outcome: Extract<FileOutcome, { filed: true }>;
  try {
    const open = await listOpenIssues(config, REPORT_LABEL);
    const duplicate = findDuplicate(open, report.groupKey);
    if (duplicate) {
      let earlier = 1;
      try {
        earlier = Math.max(1, await store.countForIssue(duplicate.number));
      } catch {
        // error-reporting: log-only — the count is a convenience in the comment; the comment goes out without it.
        earlier = 1;
      }
      await commentOnIssue(config, duplicate.number, duplicateComment(report, now, earlier + 1));
      outcome = { filed: true, issueNumber: duplicate.number, url: duplicate.html_url, duplicate: true, reports: earlier + 1 };
    } else {
      const labels = [REPORT_LABEL, isClearDefect(report) ? TASK_LABEL : TRIAGE_LABEL];
      const created = await createIssue(config, { title: issueTitle(report.groupKey), body: issueBody(report, now), labels });
      outcome = { filed: true, issueNumber: created.number, url: created.html_url, duplicate: false, reports: 1 };
    }
  } catch (error) {
    // error-reporting: log-only — `githubFailed` reports a refusal itself (reportServerError) and logs an outage.
    return githubFailed(error);
  }

  try {
    await store.save({
      reference: report.reference,
      userId: report.userId,
      issueNumber: outcome.issueNumber,
      groupKey: report.groupKey,
      workspaceId: report.workspaceId ?? null,
      reportedAt: now,
    });
  } catch (error) {
    // The issue exists; only the "fixed" email to this reporter is lost.
    await reportServerError(error, 'issue_reports.save', { distinctId: report.userId });
  }
  return outcome;
}
