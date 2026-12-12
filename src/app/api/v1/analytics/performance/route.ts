import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { resolveWorkspace } from '@/lib/api-v1/workspace';
import { MAX_WINDOW_DAYS, buildWorkspacePerformance, parsePerformanceRange } from '@/lib/metrics/performance';
import { withApiRequestAnalytics } from '@/lib/api-v1/request-analytics';
import { clampHistoryDays, workspaceEngagementHistory, workspaceFollowerHistory } from '@/lib/metrics/engagement-history';
import { performanceCoverage, performanceSheet } from '@/lib/metrics/performance-table';
import { loadReadbackGaps } from '@/lib/metrics/readback-gap';
import { buildPerformanceFindings } from '@/lib/metrics/performance-findings';
import { derivedMetricsNoteFields } from '@/lib/metrics/derived-metrics-note';
import { loadVersionComparison } from '@/lib/metrics/version-comparison-server';
import { isYouTubePlatform, youtubeOffApi } from '@/lib/api-v1/youtube-off-api';

/**
 * `GET /api/v1/analytics/performance` — lifetime metrics per published post,
 * and per-platform totals, over a window.
 *
 * The same `buildWorkspacePerformance` the analytics page and MCP
 * `get_performance` read, so the three agree on every number, including which
 * counters a platform cannot supply (`state: 'unsupported'`) as opposed to
 * ones it did not answer this time (`unreadable`). Metrics refresh every six
 * hours; nothing here forces a refresh.
 *
 * A report, not a list: bounded by the window and `limit` (at most 500 rows),
 * so it is not cursor-paged.
 *
 * `postId` or `campaignId` answers `version_comparison` instead: one post's
 * versions on each network ranked, "where it did best", as MCP
 * `get_performance(post_id | campaign_id)`'s `versions`.
 */
async function handleGet(request: NextRequest) {
  let ownerId: string | undefined;

  try {
    const auth = await authenticateApiV1(request, { scope: 'read' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);
    const params = new URL(request.url).searchParams;

    const workspace = await resolveWorkspace(ownerId, params.get('workspaceId') || undefined);
    if (!workspace.ok) {
      return apiError(
        workspace.code === 'workspace_not_found' ? 404 : 400,
        'invalid_request_error',
        workspace.code,
        workspace.message,
        'workspaceId',
        headers,
      );
    }

    // One post's versions compared: no window, the post's lifetime numbers.
    const postId = params.get('postId') || undefined;
    const campaignId = params.get('campaignId') || undefined;
    if (postId || campaignId) {
      const result = await loadVersionComparison(workspace.workspaceId, postId ? { postId } : { campaignId });
      if (!result.ok) {
        return apiError(
          404,
          'invalid_request_error',
          'post_not_found',
          postId ? `No post \`${postId}\` in this workspace.` : `No post with campaignId \`${campaignId}\` in this workspace.`,
          postId ? 'postId' : 'campaignId',
          headers,
        );
      }
      return NextResponse.json(
        {
          object: 'version_comparison',
          workspaceId: workspace.workspaceId,
          ...(postId ? { postId } : {}),
          campaignId: result.campaignId,
          versions: result.comparison,
          ...(result.comparison ? {} : { message: 'This post went out on one account only, so there are no versions to compare.' }),
        },
        { headers },
      );
    }

    const rawDays = params.get('days');
    if (rawDays !== null) {
      const days = Number(rawDays);
      if (!Number.isInteger(days) || days < 1 || days > MAX_WINDOW_DAYS) {
        return apiError(
          400,
          'invalid_request_error',
          'invalid_filter',
          `\`days\` must be a whole number from 1 to ${MAX_WINDOW_DAYS}.`,
          'days',
          headers,
        );
      }
    }
    const range = parsePerformanceRange(params);
    if (!range) {
      return apiError(
        400,
        'invalid_request_error',
        'invalid_filter',
        `\`from\` and \`to\` must both be YYYY-MM-DD dates, \`from\` first, at most ${MAX_WINDOW_DAYS} days apart.`,
        params.get('from') ? 'from' : 'to',
        headers,
      );
    }

    const rawLimit = params.get('limit');
    let limit = 200;
    if (rawLimit !== null) {
      limit = Number(rawLimit);
      if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
        return apiError(400, 'invalid_request_error', 'invalid_limit', '`limit` must be an integer between 1 and 500.', 'limit', headers);
      }
    }

    // The workspace was resolved by membership above, so an account in it is
    // the caller's to report on; anything else answers 404, not an empty report.
    const accountId = params.get('accountId') || undefined;
    if (accountId) {
      const acc = await getAdminDb().collection('social_accounts').doc(accountId).get();
      const data = acc.exists ? (acc.data() as Record<string, unknown>) : undefined;
      if (!data || data.workspaceId !== workspace.workspaceId) {
        return apiError(404, 'invalid_request_error', 'account_not_found', `No social account \`${accountId}\` in this workspace.`, 'accountId', headers);
      }
      if (isYouTubePlatform(data.platform)) return youtubeOffApi(headers);
    }
    // YouTube is not on the API (`youtube_not_available_via_api`).
    if (isYouTubePlatform(params.get('platform'))) return youtubeOffApi(headers);

    const format = params.get('format');
    if (format !== null && format !== 'table') {
      return apiError(400, 'invalid_request_error', 'invalid_filter', '`format` must be `table` or omitted.', 'format', headers);
    }

    const truthy = (name: string) => params.get(name) === 'true' || params.get(name) === '1';
    const platform = params.get('platform') || undefined;
    const inView = (r: Record<string, unknown>) =>
      accountId ? r.accountId === accountId : !platform || r.platform === platform;
    const historyDays = () => clampHistoryDays(Math.ceil((range.to.getTime() - range.from.getTime()) / 86_400_000));

    if (format === 'table') {
      // MCP get_performance(format="table"): the per-post counters and each
      // account's followers, flat, for a sheet or dashboard.
      const [report, followers] = await Promise.all([
        buildWorkspacePerformance(workspace.workspaceId, { from: range.from, to: range.to, platform, accountId, limit }),
        workspaceFollowerHistory(workspace.workspaceId, { days: historyDays() }),
      ]);
      return NextResponse.json(
        {
          object: 'performance_table',
          workspaceId: workspace.workspaceId,
          ...performanceSheet(report, followers.rows.filter(inView), limit),
          ...derivedMetricsNoteFields({
            accounts: report.accounts.filter((a) => (accountId ? a.id === accountId : !platform || a.platform === platform)),
            rows: report.rows.filter((r) => inView(r as unknown as Record<string, unknown>)),
          }),
        },
        { headers },
      );
    }

    // The findings compare with the previous window, so they bring `compare` along.
    const withFindings = truthy('findings');
    const performance = await buildWorkspacePerformance(workspace.workspaceId, {
      from: range.from,
      to: range.to,
      platform,
      accountId,
      limit,
      compare: truthy('compare') || withFindings,
    });

    let findings: Awaited<ReturnType<typeof buildPerformanceFindings>> | undefined;
    if (withFindings) {
      // MCP `get_performance`'s findings, from the same function.
      const { followers } = await workspaceEngagementHistory(workspace.workspaceId, { days: historyDays() });
      findings = await buildPerformanceFindings({
        workspaceId: workspace.workspaceId,
        actorId: ownerId,
        report: performance,
        followerRows: followers.rows.filter(inView),
        from: range.from,
        to: range.to,
        platform,
        accountId,
      });
    }

    // What these numbers count (posts published through Antwork) and, per
    // account, how many the platform listed that they do not, from reads
    // Antwork already holds: MCP get_performance's `coverage`, no platform call.
    const accountsInView = performance.accounts.filter((a) => (accountId ? a.id === accountId : !platform || a.platform === platform));
    const notThroughAntwork = await loadReadbackGaps(accountsInView, performance.rows, performance.window);
    const coverage = performanceCoverage(performance, notThroughAntwork, 'api');

    return NextResponse.json(
      {
        object: 'performance',
        workspaceId: workspace.workspaceId,
        ...performance,
        coverage,
        ...(findings ? { findings } : {}),
        // YouTube's derived-metrics terms: label what Antwork calculates (#3071).
        ...derivedMetricsNoteFields({ accounts: accountsInView, rows: performance.rows.filter((r) => inView(r as unknown as Record<string, unknown>)) }),
      },
      { headers },
    );
  } catch (error) {
    return apiServerError(error, 'api.v1.analytics.performance', ownerId);
  }
}

export const GET = withApiRequestAnalytics('GET /v1/analytics/performance', handleGet);
