import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { isDocumentId } from '@/lib/firestore-ids';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { fillVideoDetails } from '@/lib/media/library';
import { parseVideoDetails } from '@/lib/media/video-details';

// error-reporting: log-only — a malformed request from the agent, refused with a code; nothing was written.
const invalid = (message: string) => NextResponse.json({ error: 'invalid_arguments', message }, { status: 400 });

/**
 * POST /api/internal/workspace/[workspaceId]/media-details
 *
 * Called by the agent service (OIDC auth) for MCP `add_media` with a `title`,
 * `description` or `suggested_time` on a video the library already has:
 * `fillVideoDetails` (`src/lib/media/library.ts`) sets only what is missing.
 *
 * Body: { actorId, mediaId, details: { title?, description?, suggestedAt? } }
 * 200:  { details, detailsKept? } — what was saved, and the fields left alone
 *       because the video has its own
 * 400:  { error: 'not_a_video' }   404: { error: 'media_not_found' }
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const body = (await request.json()) as Record<string, unknown>;
    if (typeof body.actorId !== 'string' || !body.actorId) return invalid('actorId is required.');
    if (typeof body.mediaId !== 'string' || !isDocumentId(body.mediaId)) return invalid('mediaId is required.');
    const parsed = parseVideoDetails((body.details ?? {}) as Record<string, unknown>);
    if (!parsed.ok) return invalid(parsed.message);
    if (!(await isWorkspaceMember(body.actorId, workspaceId))) {
      return NextResponse.json({ error: 'Actor is not a member of this workspace' }, { status: 403 });
    }
    const result = await fillVideoDetails(workspaceId, body.mediaId, parsed.details);
    if (!result.ok) return NextResponse.json({ error: result.code }, { status: result.code === 'not_a_video' ? 400 : 404 });
    return NextResponse.json({ details: result.saved, ...(result.kept.length ? { detailsKept: result.kept } : {}) });
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.media_details', { body: { error: 'Failed to save the details.' }, workspaceId });
  }
}
