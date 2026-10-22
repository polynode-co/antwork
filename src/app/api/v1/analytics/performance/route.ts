import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { resolveWorkspace } from '@/lib/api-v1/workspace';
import { MAX_WINDOW_DAYS, buildWorkspacePerformance, parsePerformanceRange } from '@/lib/metrics/performance';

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
 */
export async function GET(request: NextRequest) {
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

    // An account filter is checked against the owner, like every other id:
    // someone else's account answers 404 rather than an empty report.
    const accountId = params.get('accountId') || undefined;
    if (accountId) {
      const acc = await getAdminDb().collection('social_accounts').doc(accountId).get();
      const data = acc.exists ? (acc.data() as Record<string, unknown>) : undefined;
      if (!data || data.ownerId !== ownerId || data.workspaceId !== workspace.workspaceId) {
        return apiError(404, 'invalid_request_error', 'account_not_found', `No social account \`${accountId}\` in this workspace.`, 'accountId', headers);
      }
    }

    const performance = await buildWorkspacePerformance(workspace.workspaceId, {
      from: range.from,
      to: range.to,
      platform: params.get('platform') || undefined,
      accountId,
      limit,
      compare: params.get('compare') === 'true' || params.get('compare') === '1',
    });

    return NextResponse.json(
      { object: 'performance', workspaceId: workspace.workspaceId, ...performance },
      { headers },
    );
  } catch (error) {
    return apiServerError(error, 'api.v1.analytics.performance', ownerId);
  }
}
