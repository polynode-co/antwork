import { NextRequest, NextResponse } from 'next/server';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { resolveWorkspace } from '@/lib/api-v1/workspace';
import { loadOwnPost } from '@/lib/api-v1/send';
import { postEngagementHistory, workspaceEngagementHistory } from '@/lib/metrics/engagement-history';
import { withApiRequestAnalytics } from '@/lib/api-v1/request-analytics';
import { isYouTubePlatform, youtubeOffApi } from '@/lib/api-v1/youtube-off-api';

const MAX_DAYS = 365;

/**
 * `GET /api/v1/analytics/daily` — engagement earned per day, as a table.
 *
 * The same tables MCP `get_performance` returns as `daily` and `followers`, from the same
 * functions (`src/lib/metrics/engagement-history.ts`): one row per
 * (date, platform) plus an `all` row per date, and a `followers` table, one row
 * per (date, account). With `postId`, that post's cumulative and daily
 * counters instead, its whole history unless `days` is given.
 *
 * A null cell is a day not measured or a field the platform does not report;
 * a 0 is a measured zero. Metrics refresh every six hours and the rollup runs
 * once a day; nothing here forces either.
 */
async function handleGet(request: NextRequest) {
  let ownerId: string | undefined;

  try {
    const auth = await authenticateApiV1(request, { scope: 'read' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);
    const params = new URL(request.url).searchParams;

    let days: number | null = null;
    const rawDays = params.get('days');
    if (rawDays !== null) {
      days = Number(rawDays);
      if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) {
        return apiError(
          400,
          'invalid_request_error',
          'invalid_filter',
          `\`days\` must be a whole number from 1 to ${MAX_DAYS}.`,
          'days',
          headers,
        );
      }
    }

    const postId = params.get('postId') || undefined;
    const workspaceId = params.get('workspaceId') || undefined;

    if (postId) {
      // The post names its workspace; a `workspaceId` that disagrees is the
      // same 404 as someone else's post.
      const snap = await loadOwnPost(postId, ownerId);
      // YouTube is not on the API (`youtube_not_available_via_api`).
      if (snap && isYouTubePlatform(snap.data()?.platform)) return youtubeOffApi(headers);
      const postWorkspace = snap ? String(snap.data()?.workspaceId ?? '') : '';
      const history =
        snap && (!workspaceId || workspaceId === postWorkspace)
          ? await postEngagementHistory(postWorkspace, postId, { days })
          : null;
      if (!history) {
        return apiError(404, 'invalid_request_error', 'post_not_found', `No post \`${postId}\` on this account.`, 'postId', headers);
      }
      return NextResponse.json({ object: 'engagement_history', ...history }, { headers });
    }

    const workspace = await resolveWorkspace(ownerId, workspaceId);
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

    const history = await workspaceEngagementHistory(workspace.workspaceId, { days: days ?? 30 });
    return NextResponse.json({ object: 'engagement_history', ...history }, { headers });
  } catch (error) {
    return apiServerError(error, 'api.v1.analytics.daily', ownerId);
  }
}

export const GET = withApiRequestAnalytics('GET /v1/analytics/daily', handleGet);
