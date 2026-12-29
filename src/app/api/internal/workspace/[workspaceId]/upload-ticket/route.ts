import { NextRequest, NextResponse } from 'next/server';
import { withWorkspaceOffer } from '@/lib/billing/refusal-offer';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { givenVideoDetails, parseVideoDetails } from '@/lib/media/video-details';
import { MAX_TICKET_POSTS, mintUploadTicket } from '@/lib/media/upload-ticket';
import { queueUploadMissCheck } from '@/lib/media/upload-miss';
import { checkMediaStorage, storageRefusalForAgent } from '@/lib/media/storage-limit';

/**
 * POST /api/internal/workspace/[workspaceId]/upload-ticket
 *
 * Called by the agent service (OIDC auth) for MCP `add_media(upload=...)`:
 * `mintUploadTicket` (`src/lib/media/upload-ticket.ts`), the writer behind
 * `POST /api/v1/media` `{upload}` too, so `upload_tickets` has one writer.
 * The agent still reads and spends the ticket when the bytes reach its
 * `PUT /uploads/{ticket}`, and builds the address from its own origin.
 *
 * Body: { actorId, postIds?, size?, details? } — the posts the file attaches to (the agent
 *       checked them), and the file's size when the model gave one.
 * 200:  { ticketId, expiresAt, details? } (`details`: what the ticket keeps for the video)
 * An address for posts also queues `queueUploadMissCheck`: if no file arrives
 * and the post is still without media once it expires, the user is emailed a
 * link to add it themselves (`src/lib/media/upload-miss.ts`).
 *
 * 402:  { error: 'storage_limit_reached', userMessage, upgradeUrl, ... } — the
 *       owner's media storage is full, or `size` would overfill it. The
 *       upload endpoint checks the real bytes again before it stores them.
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
    const size = typeof body.size === 'number' && Number.isFinite(body.size) ? body.size : 0;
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
    const details = parseVideoDetails((body.details ?? {}) as Record<string, unknown>);
    // error-reporting: log-only — details the agent checks before it asks, refused with a code.
    if (!details.ok) return NextResponse.json({ error: 'invalid_arguments', message: details.message }, { status: 400 });
    if (!(await isWorkspaceMember(actorId, workspaceId))) {
      return NextResponse.json({ error: 'Actor is not a member of this workspace' }, { status: 403 });
    }
    const storage = await checkMediaStorage({ workspaceId, actorId, incomingBytes: size });
    if (!storage.ok) {
      return NextResponse.json(await withWorkspaceOffer(storageRefusalForAgent(storage.refusal), workspaceId, storage.refusal.nextPlan), { status: 402 });
    }
    const ticket = await mintUploadTicket({ userId: actorId, workspaceId, postIds: postIds as string[], details: details.details });
    await queueUploadMissCheck({ ticketId: ticket.ticketId, userId: actorId, workspaceId, postIds: ticket.postIds });
    const kept = givenVideoDetails(details.details);
    return NextResponse.json({ ticketId: ticket.ticketId, expiresAt: ticket.expiresAt.toISOString(), ...(kept ? { details: kept } : {}) });
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.upload_ticket', {
      body: { error: 'Failed to issue an upload address.' },
      workspaceId,
    });
  }
}
