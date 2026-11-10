import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { convertIdea } from '@/lib/ideas/ideas';
import { ideaAppRefusal } from '@/lib/ideas/http';

export const dynamic = 'force-dynamic';

/**
 * POST /api/workspace/[workspaceId]/ideas/[ideaId]/convert `{accountIds}`:
 * "Turn into post", one draft per account from the idea's text and media.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string; ideaId: string }> }) {
  let userId: string | undefined;
  const { workspaceId, ideaId } = await props.params;
  try {
    const auth = await verifyAuthOrRespond(request);
    if (auth instanceof NextResponse) return auth;
    userId = auth.userId;
    const body = (await request
      .json()
      // error-reporting: log-only — a malformed body is refused as accounts_required.
      .catch(() => ({}))) as Record<string, unknown>;
    const result = await convertIdea(userId, workspaceId, ideaId, body?.accountIds);
    if (!result.ok) return ideaAppRefusal(result);
    return NextResponse.json({ idea: result.idea, postIds: result.postIds, campaignId: result.campaignId, failed: result.failed });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.ideas.convert', { body: { error: 'Failed to create the drafts.' }, distinctId: userId, workspaceId });
  }
}
