import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { callerIp, rateLimit } from '@/lib/rate-limit';
import { buildAnalyticsCsv } from '@/lib/metrics/analytics-csv';
import { loadClientReport, readReportWorkspace, resolveReportLink } from '@/lib/client-links/report-data';
import { defaultReportMonth, parseReportMonth } from '@/lib/client-links/report';

export const dynamic = 'force-dynamic';

/** Downloads per caller per window: a client flicking through a year of months never meets it. */
const DOWNLOADS_PER_WINDOW = 30;
const WINDOW_MS = 10 * 60_000;

/**
 * GET /api/client/[token]/report/csv?month=YYYY-MM: the month's posts from
 * the client report (Agency) as a CSV, one row per post and network, in the
 * Analytics page's export format (`buildAnalyticsCsv`: a blank, never a 0,
 * for what a network does not report).
 *
 * No login: the link token is the credential, and it must have the `report`
 * scope with the owner's plan still including reports, exactly as the page.
 * `month` is one the page offers (the last 12); without it, the page's
 * default month. Rate limited per caller before anything is read.
 */
export async function GET(request: NextRequest, props: { params: Promise<{ token: string }> }) {
  const { token } = await props.params;

  const limited = rateLimit(`client-report-csv:${callerIp(request.headers) ?? token.slice(0, 24)}`, DOWNLOADS_PER_WINDOW, WINDOW_MS);
  if (!limited.allowed) {
    // error-reporting: log-only — the limiter working
    return NextResponse.json(
      { error: 'Too many downloads in a row. Wait a few minutes and try again.', code: 'rate_limited' },
      { status: 429, headers: { 'Retry-After': String(limited.retryAfterSeconds) } }
    );
  }

  let linkId: string | undefined;
  try {
    const link = await resolveReportLink(token);
    if (!link) {
      // error-reporting: log-only — a dead link, or one without the report, is a page that does not exist
      return NextResponse.json({ error: 'This report is not available.', code: 'not_found' }, { status: 404 });
    }
    linkId = link.id;

    const now = Date.now();
    const workspace = await readReportWorkspace(link.workspaceId);
    const tz = workspace.timezone ?? 'UTC';
    const raw = request.nextUrl.searchParams.get('month');
    const month = raw === null ? defaultReportMonth(now, tz) : parseReportMonth(raw, now, tz);
    if (!month) {
      // error-reporting: log-only — a month the page never offers
      return NextResponse.json({ error: 'Pick one of the last 12 months.', code: 'invalid_month' }, { status: 400 });
    }

    const report = await loadClientReport(link.workspaceId, month, tz, now);
    const csv = buildAnalyticsCsv(report.rows, (id) => report.accountLabels[id]);
    const slug = workspace.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'workspace';

    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="antwork-report-${slug}-${month}.csv"`,
        'Cache-Control': 'private, no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Robots-Tag': 'noindex',
      },
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.client.report_csv', {
      body: { error: 'The report did not download. Please try again.', code: 'failed' },
      clientLinkId: linkId,
    });
  }
}
