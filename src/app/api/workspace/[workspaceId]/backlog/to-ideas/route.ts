import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { movePostsToIdeas } from '@/lib/ideas/from-posts';
import { ideaAppRefusal } from '@/lib/ideas/http';

export const dynamic = 'force-dynamic';

/**
 * POST /api/workspace/[workspaceId]/backlog/to-ideas `{postIds}`: the Ideas &
 * drafts tab's "Move to Ideas". Answers per draft, `{moved, notMoved}`
 * (`src/lib/ideas/from-posts.ts`).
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
      // error-reporting: log-only — a malformed body is refused as invalid_posts.
      .catch(() => ({}))) as Record<string, unknown>;
    const result = await movePostsToIdeas(userId, workspaceId, body?.postIds, 'web');
    if (!result.ok) return ideaAppRefusal(result);
    const { moved, notMoved, movedCount, notMovedCount } = result;
    return NextResponse.json({ moved, notMoved, movedCount, notMovedCount });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.backlog.to_ideas', { body: { error: 'Failed to move the drafts.' }, distinctId: userId, workspaceId });
  }
}
