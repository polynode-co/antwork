import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { MAX_TICKET_POSTS, mintUploadTicket } from '@/lib/media/upload-ticket';

/**
 * POST /api/internal/workspace/[workspaceId]/upload-ticket
 *
 * Called by the agent service (OIDC auth) for MCP `add_media(upload=...)`:
 * `mintUploadTicket` (`src/lib/media/upload-ticket.ts`), the writer behind
 * `POST /api/v1/media` `{upload}` too, so `upload_tickets` has one writer.
 * The agent still reads and spends the ticket when the bytes reach its
 * `PUT /uploads/{ticket}`, and builds the address from its own origin.
 *
 * Body: { actorId, postIds? } — the posts the file attaches to (the agent checked them).
 * 200:  { ticketId, expiresAt }
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const { actorId } = body;
    const postIds = body.postIds ?? [];
    if (
      typeof actorId !== 'string' ||
      !actorId ||
      !Array.isArray(postIds) ||
      !postIds.every((p) => typeof p === 'string') ||
      postIds.length > MAX_TICKET_POSTS
    ) {
      // error-reporting: log-only — a ticket request without an actor or with too many posts, refused with a code.
      return NextResponse.json(
        { error: 'invalid_arguments', message: `actorId is required; postIds a list of at most ${MAX_TICKET_POSTS} ids.` },
        { status: 400 }
      );
    }
    if (!(await isWorkspaceMember(actorId, workspaceId))) {
      return NextResponse.json({ error: 'Actor is not a member of this workspace' }, { status: 403 });
    }
    const ticket = await mintUploadTicket({ userId: actorId, workspaceId, postIds: postIds as string[] });
    return NextResponse.json({ ticketId: ticket.ticketId, expiresAt: ticket.expiresAt.toISOString() });
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.upload_ticket', {
      body: { error: 'Failed to issue an upload address.' },
      workspaceId,
    });
  }
}
