import { NextRequest, NextResponse } from 'next/server';
import { withWorkspaceOffer } from '@/lib/billing/refusal-offer';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { givenVideoDetails, parseVideoDetails } from '@/lib/media/video-details';
import { mediaKindFromSource, mediaNameFromSource, registerMedia } from '@/lib/media/library';
import { checkMediaStorage, storageRefusalForAgent } from '@/lib/media/storage-limit';

/**
 * POST /api/internal/workspace/[workspaceId]/media-register
 *
 * Called by the agent service (OIDC auth) for a file it stored itself: MCP
 * `add_media(file=...)` (a ChatGPT attachment it downloaded) and its
 * `PUT /uploads/{ticket}` endpoint. The bytes stay the agent's to move (an
 * upload of up to 1 GB, over HTTP/2); the library record is `registerMedia`
 * (`src/lib/media/library.ts`), the one the web's upload and the URL ingest
 * write, typed and named by `mediaKindFromSource` / `mediaNameFromSource`.
 * Until 2026-10-24 the agent wrote its own, thinner record
 * (`register_media_record`).
 *
 * Body: { actorId, url, mimeType, urlHint?, durationSeconds?, size?, details? } (`details`: a video's
 *       title, description and suggestedAt)
 * 200:  { mediaId, type, details? } (`details`: what the record keeps of them; the agent reports only that)
 * 402:  { error: 'storage_limit_reached', ... } — the backstop: the agent asks
 *       `storage-check` before it stores, so this answers only a race, and
 *       the agent then removes the file it stored.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const { actorId, url, mimeType, urlHint, durationSeconds, size } = body;
    if (
      typeof actorId !== 'string' ||
      !actorId ||
      typeof url !== 'string' ||
      !/^https:\/\//i.test(url) ||
      typeof mimeType !== 'string' ||
      (urlHint !== undefined && urlHint !== null && typeof urlHint !== 'string') ||
      (durationSeconds !== undefined && durationSeconds !== null && typeof durationSeconds !== 'number') ||
      (size !== undefined && size !== null && typeof size !== 'number')
    ) {
      // error-reporting: log-only — a register call missing its actor, https url or type: the agent's bug, refused with a code.
      return NextResponse.json(
        { error: 'invalid_arguments', message: 'actorId, an https url and mimeType are required.' },
        { status: 400 }
      );
    }
    const details = parseVideoDetails((body.details ?? {}) as Record<string, unknown>);
    // error-reporting: log-only — details the agent checks before it stores a file, refused with a code.
    if (!details.ok) return NextResponse.json({ error: 'invalid_arguments', message: details.message }, { status: 400 });
    if (!(await isWorkspaceMember(actorId, workspaceId))) {
      return NextResponse.json({ error: 'Actor is not a member of this workspace' }, { status: 403 });
    }

    const storage = await checkMediaStorage({
      workspaceId,
      actorId,
      incomingBytes: typeof size === 'number' ? size : 0,
    });
    if (!storage.ok) {
      return NextResponse.json(await withWorkspaceOffer(storageRefusalForAgent(storage.refusal), workspaceId, storage.refusal.nextPlan), { status: 402 });
    }

    const hint = typeof urlHint === 'string' && urlHint ? urlHint : null;
    const type = mediaKindFromSource(hint, mimeType);
    const mediaId = await registerMedia({
      workspaceId,
      userId: actorId,
      url,
      name: mediaNameFromSource(hint, mimeType),
      type,
      size: typeof size === 'number' ? size : undefined,
      // A length is kept for a video record only, as the agent kept it.
      durationSeconds: type === 'video' ? durationSeconds : null,
      savedVia: 'ai',
      details: details.details,
    });
    const kept = type === 'video' ? givenVideoDetails(details.details) : null;
    return NextResponse.json({ mediaId, type, ...(kept ? { details: kept } : {}) });
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.media_register', {
      body: { error: 'Failed to add the file to the library.' },
      workspaceId,
    });
  }
}
