import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { scheduleBacklog } from '@/lib/ideas/backlog';

export const dynamic = 'force-dynamic';

/**
 * POST /api/workspace/[workspaceId]/backlog/schedule `{postIds, tiktokSettings?}`:
 * the Ideas & drafts tab's "Schedule into free slots". `tiktokSettings` is the
 * person's one answer per TikTok account for the batch, keyed by account id.
 * Answers per draft (`src/lib/ideas/backlog.ts`).
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  let userId: string | undefined;
  const { workspaceId } = await props.params;
  try {
    const auth = await verifyAuthOrRespond(request);
    if (auth instanceof NextResponse) return auth;
    userId = auth.userId;
    const body = (await request
      .json()
      // error-reporting: log-only — a malformed body is refused as invalid_body.
      .catch(() => ({}))) as Record<string, unknown>;
    const result = await scheduleBacklog(userId, workspaceId, body?.postIds, body?.tiktokSettings);
    if (!result.ok) return NextResponse.json({ error: result.message, code: result.code }, { status: result.status });
    return NextResponse.json({ results: result.results });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.backlog.schedule', { body: { error: 'Failed to schedule the drafts.' }, distinctId: userId, workspaceId });
  }
}
