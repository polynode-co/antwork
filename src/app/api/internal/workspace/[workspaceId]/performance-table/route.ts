import { NextRequest, NextResponse } from 'next/server';
import { manualRefreshAccounts } from '@/lib/services/metrics-refresh-service';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { ownerHasAnalytics } from '@/lib/billing/analytics-access';
import { analyticsRefusalFields } from '@/lib/billing/limit-reply';
import { withWorkspaceOffer } from '@/lib/billing/refusal-offer';
import { getAdminDb } from '@/lib/firebase-admin';
import { buildWorkspacePerformance } from '@/lib/metrics/performance';
import { performanceCoverage, performanceSheet, performanceTable } from '@/lib/metrics/performance-table';
import { workspaceEngagementHistory, workspaceFollowerHistory } from '@/lib/metrics/engagement-history';
import { accountDailyRows } from '@/lib/metrics/account-daily';
import { dailySeries, followerSeries, intervalFor, slimRows } from '@/lib/metrics/performance-series';
import { buildPerformanceFindings } from '@/lib/metrics/performance-findings';
import { loadReadbackGaps } from '@/lib/metrics/readback-gap';
import { tiktokScopeGaps, tiktokScopeNextStep } from '@/lib/metrics/tiktok-scope-hint';
import { buildConnectLinks } from '@/lib/connections/connect-links';
import { derivedMetricsNoteFields } from '@/lib/metrics/derived-metrics-note';

// error-reporting: log-only — a malformed request from the agent, refused with
// a code; nothing was read.
const invalid = (message: string) => NextResponse.json({ error: 'invalid_arguments', message }, { status: 400 });

/**
 * POST /api/internal/workspace/[workspaceId]/performance-table
 *
 * Called by the agent service (OIDC auth) for MCP `get_performance` once
 *: `buildWorkspacePerformance` (what the
 * analytics page and `GET /api/v1/analytics/performance` read) shaped into the
 * tool's table by `performanceTable`. The agent adds its stamps.
 *
 * Body: { actorId, days (1-365), limit (1-50), platform?, accountId?, report?, format?, refresh? }
 * `refresh: true` re-reads the accounts in view from their networks first (the
 * analytics page's Refresh button, `manualRefreshAccounts`) and adds `refresh`,
 * what that did per account.
 * 200:  { schema, rows, rowCount, platformTotals, window }, or with no rows
 *       { schema, rows: [], rowCount: 0, platformTotals: [], message, empty: true }
 *       With `report` and `format: 'series'` (the tool's default since 2026-11-13,
 *       #2871): `daily` and `followers` as columns (`performance-series.ts`) and
 *       the post rows without their unmeasured cells; `format: 'rows'` or none
 *       keeps the long tables.
 *       With `format: 'table'`: `performanceSheet`, the compact per-post and
 *       per-account rows for a dashboard or sheet, and nothing else.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await request.json()) as {
      actorId?: unknown;
      days?: unknown;
      limit?: unknown;
      platform?: unknown;
      accountId?: unknown;
      report?: unknown;
      format?: unknown;
      refresh?: unknown;
    };
    if (typeof body.actorId !== 'string' || !body.actorId) return invalid('actorId is required.');
    if (!Number.isInteger(body.days) || (body.days as number) < 1 || (body.days as number) > 365) {
      return invalid('days must be an integer from 1 to 365.');
    }
    if (!Number.isInteger(body.limit) || (body.limit as number) < 1 || (body.limit as number) > 50) {
      return invalid('limit must be an integer from 1 to 50.');
    }
    if (body.platform != null && typeof body.platform !== 'string') return invalid('platform must be a string.');
    if (body.accountId != null && (typeof body.accountId !== 'string' || !body.accountId)) {
      return invalid('accountId must be a string.');
    }
    if (body.format != null && !['table', 'rows', 'series'].includes(body.format as string)) {
      return invalid("format must be 'series', 'rows', 'table' or omitted.");
    }
    if (!(await isWorkspaceMember(body.actorId, workspaceId))) {
      return NextResponse.json({ error: 'Actor is not a member of this workspace' }, { status: 403 });
    }
    // Free on the plans has no analytics: the workspace owner's plan decides.
    // A machine code, so the MCP tool re-emits it with the upgrade link.
    const workspace = await getAdminDb().collection('workspaces').doc(workspaceId).get();
    if (!(await ownerHasAnalytics(workspace.data()?.ownerId))) {
      // error-reporting: log-only — a plan outcome, not a defect.
      return NextResponse.json(
        await withWorkspaceOffer({ error: 'analytics_requires_upgrade', ...analyticsRefusalFields(workspaceId) }, workspaceId),
        { status: 402 }
      );
    }

    // The window the `performance` route has always used for the tool.
    const to = new Date(Date.now());
    const from = new Date(to);
    from.setUTCDate(from.getUTCDate() - ((body.days as number) - 1));
    from.setUTCHours(0, 0, 0, 0);
    const platform = (body.platform as string | null | undefined) || undefined;
    const accountId = (body.accountId as string | null | undefined) || undefined;
    const inView = (row: Record<string, unknown>) =>
      accountId ? row.accountId === accountId : !platform || row.platform === platform;
    // YouTube's derived-metrics terms: label what Antwork calculates (#3071).
    const derivedNote = (report: { accounts: Array<{ id: string; platform: string }>; rows: ReadonlyArray<{ accountId?: string; platform?: string }> }) =>
      derivedMetricsNoteFields({
        accounts: report.accounts.filter((a) => (accountId ? a.id === accountId : !platform || a.platform === platform)),
        rows: report.rows.filter((r) => (accountId ? r.accountId === accountId : !platform || r.platform === platform)),
      });

    // The Refresh button, for an AI: re-read the accounts in view first. A
    // shorter budget than the page's, since the report is still to build
    // inside one tool call.
    const refreshNote =
      body.refresh === true
        ? { refresh: await manualRefreshAccounts(workspaceId, { accountId, platform, from, to, budgetMs: 15_000 }) }
        : {};

    if (body.format === 'table') {
      // The same report without `compare`, and the follower table alone: a
      // subset of the reads the full answer makes.
      const [report, followers] = await Promise.all([
        buildWorkspacePerformance(workspaceId, { from, to, platform, accountId, limit: 200 }),
        workspaceFollowerHistory(workspaceId, { days: body.days as number }),
      ]);
      return NextResponse.json({ ...performanceSheet(report, followers.rows.filter(inView), body.limit as number), ...derivedNote(report), ...refreshNote });
    }

    const withReport = body.report === true;
    const report = await buildWorkspacePerformance(workspaceId, {
      from,
      to,
      platform,
      accountId,
      limit: 200,
      ...(withReport ? { compare: true } : {}),
    });
    // A TikTok token connected without the `video.list` scope reads every
    // engagement cell as `requires_elevated_scope`; say so with the fix, as the
    // analytics page does, rather than leave the AI with null cells (#2702).
    const scopeGaps = tiktokScopeGaps(report);
    let reconnectUrl: string | undefined;
    if (scopeGaps.length) {
      try {
        reconnectUrl = (await buildConnectLinks(body.actorId, workspaceId)).urls.tiktok;
      } catch (error) {
        // error-reporting: log-only — the hint stands without the link; get_connection_urls has it.
        console.warn('[performance-table] TikTok reconnect link unavailable:', error instanceof Error ? error.message : error);
      }
    }
    const table = {
      ...performanceTable(report, body.limit as number),
      ...derivedNote(report),
      ...(scopeGaps.length
        ? { accessGaps: scopeGaps, ...(reconnectUrl ? { reconnectUrl } : {}), nextStep: tiktokScopeNextStep(reconnectUrl) }
        : {}),
    };
    if (!withReport) return NextResponse.json({ ...table, ...refreshNote });

    // `get_performance` since 2026-10-30: the per-day table and the follower
    // table `get_engagement_history` returned, and the findings, in one call.
    const { followers, ...history } = await workspaceEngagementHistory(workspaceId, { days: body.days as number });
    // The daily table is per platform, so an account narrows it to its platform.
    const dailyPlatform = accountId ? report.accounts.find((a) => a.id === accountId)?.platform : platform;
    let dailyRows = dailyPlatform ? history.rows.filter((r) => r.platform === dailyPlatform) : history.rows;
    // The rollup is per platform: with other accounts on that platform, the
    // platform's rows are theirs too, so the account's own are built (#2892).
    let accountChangeTotals: Record<string, Record<string, number>> | null = null;
    let dailyMessage: string | undefined;
    if (accountId && dailyPlatform) {
      try {
        const own = await accountDailyRows(workspaceId, { id: accountId, platform: dailyPlatform }, dailyRows);
        if (own) {
          dailyRows = own.rows;
          accountChangeTotals = own.changeTotals;
        }
      } catch (error) {
        // error-reporting: log-only — the per-day table is one part of the
        // answer; the platform's rows would be other accounts' numbers under
        // this one's name, so the table is left empty and says why.
        console.warn('[performance-table] account daily rows unavailable:', error instanceof Error ? error.message : error);
        dailyRows = [];
        accountChangeTotals = {};
        dailyMessage = "This account's own per-day numbers could not be read just now; the post rows and followers stand. Try again shortly.";
      }
    }
    const followerRows = followers.rows.filter(inView);
    const findings = await buildPerformanceFindings({
      workspaceId,
      actorId: body.actorId,
      report,
      followerRows,
      from,
      to,
      platform,
      accountId,
    });
    // The daily table's own totals are the sum of daily growth, not lifetime
    // numbers per post. Under the same name as the top-level `platformTotals`
    // an AI read them as two answers to one question (2026-11-06), so here
    // they are `changeTotals`, and `coverage` says what each counts.
    const { platformTotals: changeTotals, ...dailyHistory } = history;
    // Posts the platform listed that this report does not count, from reads
    // Antwork already holds: no platform call (2026-11-06, TikTok 10 vs 5).
    const accountsInView = report.accounts.filter((a) => (accountId ? a.id === accountId : !platform || a.platform === platform));
    const notThroughAntwork = await loadReadbackGaps(accountsInView, report.rows, report.window);
    const daily = { ...dailyHistory, changeTotals: accountChangeTotals ?? changeTotals, ...(dailyMessage ? { message: dailyMessage } : {}) };
    if (body.format === 'series') {
      // Columns for a chart, weekly past 31 days: 155k characters for 30 days
      // and 303k for 90 became one tool result (#2871).
      const dailyHead: Record<string, unknown> = { ...daily };
      for (const key of ['schema', 'rows', 'rowCount']) delete dailyHead[key];
      const tableRest: Record<string, unknown> = { ...table };
      const postRows = (tableRest.rows ?? []) as Array<Record<string, unknown>>;
      delete tableRest.schema;
      return NextResponse.json({
        ...tableRest,
        format: 'series',
        rows: slimRows(postRows),
        coverage: performanceCoverage(report, notThroughAntwork),
        daily: { ...dailyHead, ...dailySeries(dailyRows, intervalFor(body.days as number)) },
        followers: followerSeries(followerRows, { from: history.startDate, to: history.endDate }, intervalFor(body.days as number)),
        findings,
        ...refreshNote,
      });
    }
    return NextResponse.json({
      ...table,
      coverage: performanceCoverage(report, notThroughAntwork),
      daily: { ...daily, rows: dailyRows, rowCount: dailyRows.length },
      followers: { ...followers, rows: followerRows, rowCount: followerRows.length },
      findings,
      ...refreshNote,
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.performance_table', {
      body: { error: 'Failed to build workspace performance' },
      workspaceId,
    });
  }
}
