import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { deleteMedia } from '@/lib/media/library';
import { pythonIsoformat } from '@/lib/mcp/python-format';

/**
 * POST /api/internal/workspace/[workspaceId]/delete-media
 *
 * Called by the agent service (OIDC auth) for MCP `delete_media` once
 * `MEDIA_LIBRARY_VIA_NEXT` is on: `deleteMedia` in `src/lib/media/library.ts`
 * with `refuseInUse`, the rule `DELETE /api/v1/media/{id}` applies.
 *
 * Body: { actorId, mediaId }
 * 200:  { deletedMediaId }
 * 404:  { error: 'media_not_found' } — no such file, or another workspace's.
 * 409:  { error: 'media_in_use', name, usedInPosts: [{id, status, scheduledFor}] }
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await request.json()) as { actorId?: unknown; mediaId?: unknown };
    if (typeof body.actorId !== 'string' || !body.actorId || typeof body.mediaId !== 'string' || !body.mediaId) {
      // error-reporting: log-only — a malformed request from the agent, refused with a code.
      return NextResponse.json({ error: 'invalid_arguments', message: 'actorId and mediaId are required.' }, { status: 400 });
    }
    if (!(await isWorkspaceMember(body.actorId, workspaceId))) {
      return NextResponse.json({ error: 'Actor is not a member of this workspace' }, { status: 403 });
    }

    // The agent's `scheduledFor` format, so `usedInPosts` reads as it did.
    const result = await deleteMedia(workspaceId, body.mediaId, { refuseInUse: true, formatDate: pythonIsoformat });
    if (result.status === 'not_found' || result.status === 'other_workspace') {
      // error-reporting: log-only — a file the caller cannot see; the tool says "Media not found."
      return NextResponse.json({ error: 'media_not_found', message: 'Media not found.' }, { status: 404 });
    }
    if (result.status === 'in_use') {
      // error-reporting: log-only — the deliberate in-use refusal; the tool names the posts.
      return NextResponse.json(
        { error: 'media_in_use', name: result.name, usedInPosts: result.usedInPosts },
        { status: 409 },
      );
    }
    return NextResponse.json({ deletedMediaId: result.mediaId });
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.delete_media', {
      body: { error: 'Failed to delete media.' },
      workspaceId,
    });
  }
}
