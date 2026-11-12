import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { deleteIdea, getIdea, updateIdea } from '@/lib/ideas/ideas';
import { ideaAppRefusal } from '@/lib/ideas/http';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ workspaceId: string; ideaId: string }> };

/** GET / PATCH / DELETE /api/workspace/[workspaceId]/ideas/[ideaId]: read, edit or delete one idea. */
export async function GET(request: NextRequest, props: Params) {
  let userId: string | undefined;
  const { workspaceId, ideaId } = await props.params;
  try {
    const auth = await verifyAuthOrRespond(request);
    if (auth instanceof NextResponse) return auth;
    userId = auth.userId;
    const result = await getIdea(userId, workspaceId, ideaId);
    if (!result.ok) return ideaAppRefusal(result);
    return NextResponse.json({ idea: result.idea });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.ideas.get', { body: { error: 'Failed to load the idea.' }, distinctId: userId, workspaceId });
  }
}

export async function PATCH(request: NextRequest, props: Params) {
  let userId: string | undefined;
  const { workspaceId, ideaId } = await props.params;
  try {
    const auth = await verifyAuthOrRespond(request);
    if (auth instanceof NextResponse) return auth;
    userId = auth.userId;
    const body = (await request
      .json()
      // error-reporting: log-only — a malformed body changes nothing; the idea is answered as it is.
      .catch(() => ({}))) as Record<string, unknown>;
    const result = await updateIdea(userId, workspaceId, ideaId, body ?? {});
    if (!result.ok) return ideaAppRefusal(result);
    return NextResponse.json({ idea: result.idea });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.ideas.update', { body: { error: 'Failed to save the idea.' }, distinctId: userId, workspaceId });
  }
}

export async function DELETE(request: NextRequest, props: Params) {
  let userId: string | undefined;
  const { workspaceId, ideaId } = await props.params;
  try {
    const auth = await verifyAuthOrRespond(request);
    if (auth instanceof NextResponse) return auth;
    userId = auth.userId;
    const result = await deleteIdea(userId, workspaceId, ideaId);
    if (!result.ok) return ideaAppRefusal(result);
    return NextResponse.json({ deleted: result.deleted });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.ideas.delete', { body: { error: 'Failed to delete the idea.' }, distinctId: userId, workspaceId });
  }
}
