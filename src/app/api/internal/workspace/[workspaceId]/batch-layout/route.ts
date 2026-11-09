import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { isDocumentId } from '@/lib/firestore-ids';
import { checkBatchLayout } from '@/lib/posts/batch-layout';

/**
 * POST /api/internal/workspace/[workspaceId]/batch-layout
 *
 * Internal endpoint called by the agent service (OIDC auth) before it applies
 * a `schedule_post(schedules)` / `update_post(updates)` batch: which of its
 * moves must not be made, because the final layout would break the gap or
 * daily-cap rules (`checkBatchLayout`). Writes nothing.
 *
 * Body: { moves: [{ postId, scheduledFor }], staying?: [postId] } (at most 50
 * each, moves in the order the batch applies them; `staying`: batch posts
 * whose own change was refused). Answer: { refused: [{ postId, error, message, ... }] },
 * `error` being the commit's own code or `batch_conflict` with `dependsOn`.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const params = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { moves, staying = [] } = await request.json();
    if (
      !Array.isArray(moves) ||
      moves.length > 50 ||
      !moves.every((m) => m && isDocumentId(m.postId) && typeof m.scheduledFor === 'string') ||
      !Array.isArray(staying) ||
      staying.length > 50 ||
      !staying.every(isDocumentId)
    ) {
      // error-reporting: log-only — a malformed request from our own agent, refused with a code.
      return NextResponse.json(
        { error: 'invalid_arguments', message: 'moves is a list of at most 50 {postId, scheduledFor}.' },
        { status: 400 },
      );
    }
    return NextResponse.json({ refused: await checkBatchLayout(params.workspaceId, moves, staying) });
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.batch_layout', {
      body: { error: 'Failed to check the batch layout' },
      workspaceId: params.workspaceId,
    });
  }
}
