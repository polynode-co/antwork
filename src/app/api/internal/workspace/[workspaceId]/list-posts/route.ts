import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { agentAttention, agentListPosts } from '@/lib/posts/agent-post-reads';

// error-reporting: log-only — a malformed request from the agent, refused with
// a code; nothing was read.
const invalid = (message: string) => NextResponse.json({ error: 'invalid_arguments', message }, { status: 400 });

const STRING_FIELDS = ['status', 'query', 'platform', 'campaignId', 'dateFrom', 'dateTo', 'cursor'] as const;

/**
 * POST /api/internal/workspace/[workspaceId]/list-posts
 *
 * Called by the agent service (OIDC auth) for MCP `list_posts` once
 *: `agentListPosts` in
 * `src/lib/posts/agent-post-reads.ts`. The agent signs media URLs, adds the
 * calendar link and its connection stamps.
 *
 * Body: { actorId, limit (1-50), status?, query?, platform?, campaignId?, dateFrom?, dateTo?, cursor?, groupByDay?, attention? }
 * 200:  { posts, totalCount, hasMore, nextCursor, query? } or, with groupByDay, { calendar, dateRange, totalPosts }, or,
 *       with attention, { attentionCounts, failed, willFail, xTooLong, firstCommentSkipped, pendingApproval, drafts, upcoming }
 *       (`agentAttention`, `limit` per bucket, the other filters ignored)
 * 400:  { error: 'invalid_date_from' | 'invalid_cursor', message }
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await request.json()) as Record<string, unknown>;
    if (typeof body.actorId !== 'string' || !body.actorId) return invalid('actorId is required.');
    if (!Number.isInteger(body.limit) || (body.limit as number) < 1 || (body.limit as number) > 50) {
      return invalid('limit must be an integer from 1 to 50.');
    }
    for (const field of STRING_FIELDS) {
      if (body[field] != null && typeof body[field] !== 'string') return invalid(`${field} must be a string.`);
    }
    if (!(await isWorkspaceMember(body.actorId, workspaceId))) {
      return NextResponse.json({ error: 'Actor is not a member of this workspace' }, { status: 403 });
    }

    if (body.attention === true) {
      return NextResponse.json(await agentAttention({ workspaceId, perBucket: body.limit as number, actorId: body.actorId }));
    }

    const str = (field: (typeof STRING_FIELDS)[number]) => (body[field] as string | null | undefined) ?? null;
    const result = await agentListPosts({
      workspaceId,
      limit: body.limit as number,
      status: str('status'),
      query: str('query'),
      platform: str('platform'),
      campaignId: str('campaignId'),
      dateFrom: str('dateFrom'),
      dateTo: str('dateTo'),
      groupByDay: body.groupByDay === true,
      cursor: str('cursor'),
    });
    if (!result.ok) {
      // error-reporting: log-only — a date the calendar cannot read, or a cursor
      // it did not issue; the model retries.
      return NextResponse.json({ error: result.code, message: result.message }, { status: 400 });
    }
    const { ok: _ok, kind: _kind, ...answer } = result;
    return NextResponse.json(answer);
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.list_posts', {
      body: { error: 'Failed to list posts.' },
      workspaceId,
    });
  }
}
