import { getAdminDb } from '@/lib/firebase-admin';
import { sendAdminNotice } from '@/lib/admin-notice';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { rateLimit, releaseRateLimit } from '@/lib/rate-limit';
import { fileReport, trackerReference } from '@/lib/issue-tracker/file-report';

/**
 * An AI client reporting something that looks like an Antwork defect, from MCP
 * `report_issue`: a tool result that contradicts what it said it did, or a user
 * telling their AI that something did not work.
 *
 * Every report is one `mcp_issue_reported` product event (counted, split on
 * `group_key`). Most also email Iker through the "Admin notices" workflow,
 * subject `[MCP report] <tool> · <code>`, so Gmail threads repeats of one bug
 * together. Two throttles keep the inbox readable, both in this instance's
 * memory (`rate-limit.ts` says why that is the right cost here): one email per
 * group key per hour, and five emails per user per day. A throttled report
 * is still an event, so nothing is lost, only not emailed.
 *
 * The AI writes `whatHappened` and `expected` freely, so they can carry post
 * copy: they go into the email and the event, never into an `$exception`
 * (this is the product-event tier, not a defect our code detected).
 *
 * Each report is also filed in the private tracker (`fileReport`,
 * `src/lib/issue-tracker/file-report.ts`): a new issue, or a comment on the
 * open one holding the same problem. The AI then gets the tracker reference
 * (`AW-<n>`) instead of the internal one, the email links the issue, and the
 * reporter hears when the fix is released (`issue-tracker/fixed-reports.ts`).
 * Without the tracker token, over its daily limits, or when GitHub fails, the
 * report goes on exactly as above, unfiled.
 */

export const ISSUE_TEXT_LIMIT = 2000;
const EXPECTED_LIMIT = 1000;
const TRAIL_LIMIT = 10;
const GROUP_WINDOW_MS = 60 * 60 * 1000;
const USER_DAILY_EMAILS = 5;
const DAY_MS = 24 * 60 * 60 * 1000;

/** One earlier tool call in the session, recorded by the agent service. */
export interface IssueTrailCall {
  tool: string;
  at: string;
  ok: boolean;
  code?: string | null;
  message?: string | null;
  args?: string | null;
}

export interface IssueReportInput {
  userId: string;
  whatHappened: string;
  expected?: string | null;
  toolName?: string | null;
  postId?: string | null;
  workspaceId?: string | null;
  clientName?: string | null;
  clientSurface?: string | null;
  /** The agent service's build, for the tracker issue. */
  agentRevision?: string | null;
  trail?: IssueTrailCall[];
}

export type IssueReportResult =
  | { ok: true; reference: string; emailed: boolean; groupKey: string; filed: boolean; message: string }
  | { ok: false; code: 'invalid_arguments'; message: string };

/** A name we put in a subject and a grouping key: a tool name or an error code, nothing a client can spell freely. */
const SLUG = /^[a-z0-9_.:-]{1,48}$/;

function slug(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const v = value.trim().toLowerCase();
  return SLUG.test(v) ? v : null;
}

function clip(value: string, limit: number): string {
  return value.length <= limit ? value : `${value.slice(0, limit)}…`;
}

/**
 * The grouping key: the tool the AI named (or the last failing call's tool),
 * and the last error code the trail saw for it. Bounded on purpose, like every
 * grouping key here: no ids, no message text.
 */
export function issueGroupKey(input: Pick<IssueReportInput, 'toolName' | 'trail'>): string {
  const trail = input.trail ?? [];
  const named = slug(input.toolName);
  const failing = [...trail].reverse().find((c) => !c.ok && (!named || c.tool === named));
  const tool = named ?? slug(failing?.tool) ?? 'general';
  const code = slug(failing?.code) ?? 'no_error';
  return `${tool}:${code}`;
}

function trailBody(trail: IssueTrailCall[]): string {
  if (!trail.length) return 'No earlier tool calls seen in this session.';
  return trail
    .map((c) => {
      const outcome = c.ok ? 'ok' : `error ${c.code ?? '?'}${c.message ? `: ${clip(c.message, 200)}` : ''}`;
      const args = c.args ? `\n    args ${clip(c.args, 300)}` : '';
      return `${c.at}  ${c.tool}  ${outcome}${args}`;
    })
    .join('\n');
}

export async function reportIssue(input: IssueReportInput): Promise<IssueReportResult> {
  const whatHappened = typeof input.whatHappened === 'string' ? input.whatHappened.trim() : '';
  if (!whatHappened) {
    return { ok: false, code: 'invalid_arguments', message: 'what_happened is required: say what went wrong.' };
  }
  const expected = typeof input.expected === 'string' ? input.expected.trim() : '';
  const trail = (Array.isArray(input.trail) ? input.trail : [])
    .filter((c): c is IssueTrailCall => !!c && typeof c.tool === 'string')
    .slice(-TRAIL_LIMIT);
  const groupKey = issueGroupKey({ toolName: input.toolName, trail });
  const [tool, code] = groupKey.split(':');
  const reference = `r_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

  // Group key first, so repeats of one bug spend nobody's daily budget; a
  // user over budget gives the key's hour back, so one noisy session
  // cannot silence the next person's report of the same bug.
  const groupGate = `issue-report:key:${groupKey}`;
  let emailed = rateLimit(groupGate, 1, GROUP_WINDOW_MS).allowed;
  if (emailed && !rateLimit(`issue-report:user:${input.userId}`, USER_DAILY_EMAILS, DAY_MS).allowed) {
    releaseRateLimit(groupGate);
    emailed = false;
  }

  const client = input.clientName || input.clientSurface || 'unknown client';

  const filing = await fileReport({
    reference,
    userId: input.userId,
    whatHappened,
    expected,
    groupKey,
    clientName: client,
    workspaceId: input.workspaceId ?? null,
    postId: input.postId ?? null,
    agentRevision: input.agentRevision ?? null,
    trail,
  });

  await captureServer(
    input.userId,
    EVENTS.MCP_ISSUE_REPORTED,
    {
      group_key: groupKey,
      tool,
      error_code: code,
      client_name: input.clientName ?? null,
      client_surface: input.clientSurface ?? null,
      has_post: !!input.postId,
      trail_length: trail.length,
      emailed,
      reference,
      filed: filing.filed,
      ...(filing.filed
        ? { tracker_issue: trackerReference(filing.issueNumber), duplicate: filing.duplicate }
        : { not_filed_reason: filing.reason }),
      what_happened: clip(whatHappened, 500),
    },
    undefined,
    { surface: 'mcp' },
  );

  if (emailed) {
    let email: string | null = null;
    try {
      const snap = await getAdminDb().collection('users').doc(input.userId).get();
      const value = snap.get('email');
      email = typeof value === 'string' && value ? value : null;
    } catch {
      // error-reporting: log-only — the email is a convenience in the notice; the report goes out without it.
      email = null;
    }
    await sendAdminNotice({
      kind: 'mcp_issue_reported',
      subject: `[MCP report] ${tool} · ${code}`,
      lines: [
        ['What happened', clip(whatHappened, ISSUE_TEXT_LIMIT)],
        ['Expected', expected ? clip(expected, EXPECTED_LIMIT) : null],
        ['Client', client],
        ['User', email ? `${email} (${input.userId})` : input.userId],
        ['Workspace', input.workspaceId],
        ['Post', input.postId],
        ['Reference', reference],
        [
          'Issue',
          filing.filed
            ? `${filing.url}${filing.duplicate ? ` (report ${filing.reports} of this problem)` : ''}`
            : `not filed (${filing.reason})`,
        ],
      ],
      body: `Recent tool calls (oldest first):\n\n${trailBody(trail)}`,
    });
  }

  if (filing.filed) {
    const tracked = trackerReference(filing.issueNumber);
    return {
      ok: true,
      reference: tracked,
      emailed,
      groupKey,
      filed: true,
      message: `Reported to the Antwork team as ${tracked}. Tell the user: we'll look at it, and they will get an email when it is fixed.`,
    };
  }
  return {
    ok: true,
    reference,
    emailed,
    groupKey,
    filed: false,
    message: 'Reported to the Antwork team, who read every report. Let the user know.',
  };
}
