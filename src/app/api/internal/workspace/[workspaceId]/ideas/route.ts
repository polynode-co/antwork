import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { createIdea, deleteIdea, getIdea, listIdeas, markIdeaConverted, updateIdea } from '@/lib/ideas/ideas';
import { movePostsToIdeas } from '@/lib/ideas/from-posts';
import { ideaAgentRefusal } from '@/lib/ideas/http';

/**
 * POST /api/internal/workspace/[workspaceId]/ideas: the agent service's door
 * to ideas (OIDC auth). MCP `create_post(idea=true)`,
 * `list_posts(status="idea")`, `create_post(idea_id=…)` and
 * `update_post(post_ids=…, status="idea")`, `update_post(idea_id=…)` and
 * `delete_post(idea_id=…)`.
 *
 * Body: { actorId, op: "list" | "create" | "get" | "update" | "delete" |
 *         "convert" | "from_posts", title?,
 *         notes?, links?, mediaUrls?, source?, ideaId?, postIds? }
 * → { ideas }, { idea }, { deleted } or (from_posts) { moved, notMoved, movedCount,
 *   notMovedCount }; a refusal is { error: <code>, message } with its status.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  let actorId: string | undefined;
  try {
    const body = (await request
      .json()
      // error-reporting: log-only — an unparseable ideas request from the agent gets the invalid_arguments 400.
      .catch(() => null)) as Record<string, unknown> | null;
    actorId = typeof body?.actorId === 'string' ? body.actorId : undefined;
    if (!body || !actorId) {
      // error-reporting: log-only — an ideas request with no actor, refused as invalid_arguments.
      return NextResponse.json({ error: 'invalid_arguments', message: 'actorId and op are required.' }, { status: 400 });
    }
    switch (body.op) {
      case 'list': {
        const r = await listIdeas(actorId, workspaceId);
        return r.ok ? NextResponse.json({ ideas: r.ideas }) : ideaAgentRefusal(r);
      }
      case 'create': {
        const r = await createIdea(actorId, workspaceId, body, 'mcp');
        return r.ok ? NextResponse.json({ idea: r.idea }) : ideaAgentRefusal(r);
      }
      case 'get': {
        const r = await getIdea(actorId, workspaceId, String(body.ideaId ?? ''));
        return r.ok ? NextResponse.json({ idea: r.idea }) : ideaAgentRefusal(r);
      }
      case 'update': {
        const fields = Object.fromEntries(
          (['title', 'notes', 'links', 'mediaUrls'] as const).filter((k) => k in body).map((k) => [k, body[k]]),
        );
        const r = await updateIdea(actorId, workspaceId, String(body.ideaId ?? ''), fields);
        return r.ok ? NextResponse.json({ idea: r.idea }) : ideaAgentRefusal(r);
      }
      case 'delete': {
        const r = await deleteIdea(actorId, workspaceId, String(body.ideaId ?? ''));
        return r.ok ? NextResponse.json({ deleted: r.deleted }) : ideaAgentRefusal(r);
      }
      case 'convert': {
        const postIds = Array.isArray(body.postIds) ? body.postIds.filter((p): p is string => typeof p === 'string') : [];
        const r = await markIdeaConverted(actorId, workspaceId, String(body.ideaId ?? ''), postIds, 'mcp');
        return r.ok ? NextResponse.json({ idea: r.idea }) : ideaAgentRefusal(r);
      }
      case 'from_posts': {
        const r = await movePostsToIdeas(actorId, workspaceId, body.postIds, 'mcp');
        if (!r.ok) return ideaAgentRefusal(r);
        const { moved, notMoved, movedCount, notMovedCount } = r;
        return NextResponse.json({ moved, notMoved, movedCount, notMovedCount });
      }
      default:
        // error-reporting: log-only — an unknown op from the agent, refused with a code.
        return NextResponse.json({ error: 'invalid_arguments', message: 'op must be list, create, get, update, delete, convert or from_posts.' }, { status: 400 });
    }
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.ideas', { body: { error: 'Failed to reach ideas.' }, distinctId: actorId, workspaceId });
  }
}
