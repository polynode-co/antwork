import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { listMediaForAgent } from '@/lib/media/library';

// error-reporting: log-only — a malformed request from the agent, refused with
// a code; nothing was read.
const invalid = (message: string) => NextResponse.json({ error: 'invalid_arguments', message }, { status: 400 });

/**
 * POST /api/internal/workspace/[workspaceId]/list-media
 *
 * Called by the agent service (OIDC auth) for MCP `list_media` once
 * `MEDIA_LIBRARY_VIA_NEXT` is on: `listMediaForAgent` in
 * `src/lib/media/library.ts`, the library the web media page and
 * `GET /api/v1/media` read. The agent signs each `url` and adds the links.
 *
 * Body: { actorId, type?, limit, cursor? }   (`cursor` is a media doc id)
 * 200:  { items: [{id, url, name, type, size, uploadedAt}], nextCursor }
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await request.json()) as { actorId?: unknown; type?: unknown; limit?: unknown; cursor?: unknown };
    if (typeof body.actorId !== 'string' || !body.actorId) return invalid('actorId is required.');
    if (!Number.isInteger(body.limit) || (body.limit as number) < 1 || (body.limit as number) > 100) {
      return invalid('limit must be an integer from 1 to 100.');
    }
    if (body.type != null && typeof body.type !== 'string') return invalid('type must be a string.');
    if (body.cursor != null && typeof body.cursor !== 'string') return invalid('cursor must be a string.');

    if (!(await isWorkspaceMember(body.actorId, workspaceId))) {
      return NextResponse.json({ error: 'Actor is not a member of this workspace' }, { status: 403 });
    }

    return NextResponse.json(
      await listMediaForAgent({
        workspaceId,
        type: (body.type as string | null | undefined) || null,
        limit: body.limit as number,
        cursorId: (body.cursor as string | null | undefined) || null,
      }),
    );
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.list_media', {
      body: { error: 'Failed to list media.' },
      workspaceId,
    });
  }
}
