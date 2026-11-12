import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { createIdea, listIdeas } from '@/lib/ideas/ideas';
import { ideaAppRefusal } from '@/lib/ideas/http';

export const dynamic = 'force-dynamic';

/**
 * GET / POST /api/workspace/[workspaceId]/ideas: the Ideas tab's
 * list and "New idea" (`src/lib/ideas/ideas.ts`). `?includeConverted=1` adds
 * the ideas already turned into posts, for the tab's Drafted group.
 */
export async function GET(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  let userId: string | undefined;
  const { workspaceId } = await props.params;
  try {
    const auth = await verifyAuthOrRespond(request);
    if (auth instanceof NextResponse) return auth;
    userId = auth.userId;
    const includeConverted = request.nextUrl.searchParams.get('includeConverted') === '1';
    const result = await listIdeas(userId, workspaceId, { includeConverted });
    if (!result.ok) return ideaAppRefusal(result);
    return NextResponse.json({ ideas: result.ideas });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.ideas.list', { body: { error: 'Failed to load ideas.' }, distinctId: userId, workspaceId });
  }
}

export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  let userId: string | undefined;
  const { workspaceId } = await props.params;
  try {
    const auth = await verifyAuthOrRespond(request);
    if (auth instanceof NextResponse) return auth;
    userId = auth.userId;
    const body = (await request
      .json()
      // error-reporting: log-only — a malformed body is answered by the validation refusal.
      .catch(() => ({}))) as Record<string, unknown>;
    const result = await createIdea(userId, workspaceId, body ?? {}, 'web');
    if (!result.ok) return ideaAppRefusal(result);
    return NextResponse.json({ idea: result.idea }, { status: 201 });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.ideas.create', { body: { error: 'Failed to save the idea.' }, distinctId: userId, workspaceId });
  }
}
