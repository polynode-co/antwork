import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { buildWorkspacePerformance } from '@/lib/metrics/performance';
import { buildEngagementSeries } from '@/lib/metrics/engagement-series';
import { buildDailyEngagement, buildDailyImpressions, utcDays } from '@/lib/metrics/daily-impressions';
import { loadPlatformDaily } from '@/lib/metrics/platform-daily';
import { ownerHasAnalytics } from '@/lib/billing/analytics-access';

export const dynamic = 'force-dynamic';

const adminDb = getAdminDb();

/**
 * Per-platform performance for the analytics page.
 *
 * Replaces `/analytics/timeseries`, which read `daily_metrics` rollups. Those
 * are a day behind by construction (the cron only ever computes yesterday while
 * the route asked through today, so the last point of every series was a
 * structural zero), lumpy by refresh tier, blank for anything past the 30-day
 * refresh horizon, and writable by a seed script. This reads lifetime
 * `platformMetrics` instead, which match what the user sees on the platform.
 *
 * Query params:
 *   - from/to  (YYYY-MM-DD) — posts published in this window, inclusive. Takes
 *              precedence over `days`. A window is two dates rather than a day
 *              count so a shared or bookmarked URL keeps meaning the same thing
 *              tomorrow.
 *   - days     (number, default 30, max 730) — fallback when from/to are absent
 *   - platform  (optional) — restrict to one platform
 *   - accountId (optional) — restrict to one connected account. Narrower than
 *              `platform`, and wins over it when both are given.
 *   - limit    (number, default 200, max 500)
 *   - compare  ('1') — also summarise the equally-long preceding window, so a
 *              card can show its change. One read over the doubled range, since
 *              both cohorts have to be built by the same capability table or
 *              the delta compares two different definitions of the same field.
 */
export async function GET(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  // Hoisted above the try so the catch can attribute the failure to a person.
  let userId: string | undefined;
  const params = await props.params;
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) return authResult;
    userId = authResult.userId;

    const workspaceId = params.workspaceId;

    const workspaceDoc = await adminDb.collection('workspaces').doc(workspaceId).get();
    if (!workspaceDoc.exists) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }
    const workspaceData = workspaceDoc.data();
    const isOwner = workspaceData?.ownerId === userId;
    const isMember = workspaceData?.members?.includes(userId);
    if (!isOwner && !isMember) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }
    // Free on the plans has no analytics; the page shows the upgrade instead.
    if (!(await ownerHasAnalytics(workspaceData?.ownerId))) {
      return NextResponse.json(
        { error: 'Analytics are part of Builder and Business', code: 'analytics_requires_upgrade' },
        { status: 402 }
      );
    }

    const searchParams = request.nextUrl.searchParams;
    const platform = searchParams.get('platform') || undefined;
    const accountId = searchParams.get('accountId') || undefined;
    const limit = parseInt(searchParams.get('limit') || '200', 10);
    const compare = searchParams.get('compare') === '1';

    const range = parseRange(searchParams);
    if (!range) {
      return NextResponse.json({ error: 'Invalid date range' }, { status: 400 });
    }
    const { from, to } = range;

    const performance = await buildWorkspacePerformance(workspaceId, {
      from,
      to,
      platform,
      accountId,
      limit,
      compare,
    });

    // Engagement EARNED per day, from the snapshot series. Returned alongside
    // rather than from its own route: the page needs both for one render, and a
    // second round trip would let the two disagree about the window.
    //
    // Never fatal. The lifetime numbers above are the page's primary content
    // and predate this by months; a snapshot query that fails should cost the
    // one chart, not the whole page.
    // Platform-reported daily figures first (see platform-daily.ts), so the
    // snapshot estimate below can leave those accounts out rather than count
    // them twice. Also never fatal: a failure here only drops the accounts
    // back to the estimate.
    const days = utcDays(from, to);
    let platformDaily: Awaited<ReturnType<typeof loadPlatformDaily>> = {
      series: [],
      exactFrom: new Map(),
      exactEngagementFrom: new Map(),
    };
    try {
      platformDaily = await loadPlatformDaily(
        workspaceId,
        { fromKey: days[0], toKey: days[days.length - 1] },
        { platform, accountId },
      );
    } catch (dailyError) {
      // error-reporting: log-only — the chart falls back to the estimate for
      // every account, which is what it showed before this source existed
      console.warn('[analytics] platform daily impressions unavailable:', dailyError);
    }

    let engagementSeries: Awaited<ReturnType<typeof buildEngagementSeries>> = [];
    try {
      engagementSeries = await buildEngagementSeries(
        workspaceId,
        { from, to },
        { platform, accountId },
        { exactReachFrom: platformDaily.exactFrom, exactEngagementFrom: platformDaily.exactEngagementFrom },
      );
    } catch (seriesError) {
      // error-reporting: log-only — a degraded chart on an otherwise complete
      // page. The composite index it needs is the likely cause and is declared
      // in firestore.indexes.json.
      console.warn('[analytics] engagement series unavailable:', seriesError);
    }

    const impressionsSeries = buildDailyImpressions({
      days,
      engagementSeries,
      platformDaily: platformDaily.series,
      publishedAt: performance.rows.map((row) => row.publishedAt),
    });

    const engagementDaily = buildDailyEngagement({
      days,
      engagementSeries,
      platformDaily: platformDaily.series,
    });

    return NextResponse.json({ ...performance, engagementDaily, impressionsSeries });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.analytics.performance', {
      distinctId: userId,
      body: { error: 'Failed to build workspace performance' },
    });
  }
}

/**
 * The reporting window, from explicit dates or from a day count.
 *
 * `from` is pinned to the start of its UTC day and `to` to the end of its own,
 * so a single-day range covers that whole day rather than the instant the
 * request happened to arrive. Inclusive of today, unlike the rollup route this
 * replaced — there is no cron in the path, so a post published an hour ago is
 * already reportable.
 *
 * Bounded at two years. The window sizes the Firestore read and, under
 * `compare`, doubles it; an unbounded `days` is a way for one request to walk
 * the whole corpus.
 */
const MAX_WINDOW_DAYS = 730;

function parseRange(params: URLSearchParams): { from: Date; to: Date } | null {
  const rawFrom = params.get('from');
  const rawTo = params.get('to');

  if (rawFrom || rawTo) {
    const from = new Date(`${rawFrom}T00:00:00.000Z`);
    const to = new Date(`${rawTo}T23:59:59.999Z`);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) return null;
    const span = (to.getTime() - from.getTime()) / 864e5;
    if (span > MAX_WINDOW_DAYS) return null;
    return { from, to };
  }

  const days = Math.min(Math.max(parseInt(params.get('days') || '30', 10) || 30, 1), MAX_WINDOW_DAYS);
  const to = new Date();
  const from = new Date(to);
  from.setUTCDate(from.getUTCDate() - (days - 1));
  from.setUTCHours(0, 0, 0, 0);
  return { from, to };
}
