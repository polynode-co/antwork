import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { deleteMedia, getMedia } from '@/lib/media/library';
import { belongsTo } from '@/lib/api-v1/workspace';
import { withApiRequestAnalytics } from '@/lib/api-v1/request-analytics';

/**
 * `DELETE /api/v1/media/{id}` — remove a file from the media library.
 *
 * MCP `delete_media`'s rules, through `deleteMedia`: the library record goes
 * (the stored file stays, as everywhere else), and a file still attached to a
 * post is refused with `media_in_use` and the posts listed, so a cleanup
 * script cannot break a scheduled post. Detach it first.
 *
 * A file in a workspace someone else owns answers 404, not 403.
 */
async function handleDelete(
  request: NextRequest,
  { params }: { params: Promise<{ mediaId: string }> },
) {
  let ownerId: string | undefined;

  try {
    const auth = await authenticateApiV1(request, { scope: 'media' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);

    const { mediaId } = await params;
    const notFound = () =>
      apiError(404, 'invalid_request_error', 'media_not_found', `No media \`${mediaId}\` on this account.`, undefined, headers);

    const media = await getMedia(mediaId);
    const workspaceId = typeof media?.workspaceId === 'string' ? media.workspaceId : '';
    if (!workspaceId) return notFound();
    const ws = await getAdminDb().collection('workspaces').doc(workspaceId).get();
    if (!ws.exists || !belongsTo(ws.data(), ownerId ?? '')) return notFound();

    const result = await deleteMedia(workspaceId, mediaId, { refuseInUse: true });
    if (result.status === 'not_found' || result.status === 'other_workspace') return notFound();
    if (result.status === 'in_use') {
      return NextResponse.json(
        {
          error: {
            type: 'invalid_request_error',
            code: 'media_in_use',
            message: `${result.name} is attached to ${result.usedInPosts.length} post(s). Remove it from them first, then delete it.`,
          },
          usedInPosts: result.usedInPosts,
        },
        { status: 409, headers },
      );
    }

    return NextResponse.json({ object: 'media_deleted', id: mediaId, deleted: true }, { headers });
  } catch (error) {
    return apiServerError(error, 'api.v1.media.delete', ownerId);
  }
}

export const DELETE = withApiRequestAnalytics('DELETE /v1/media/{mediaId}', handleDelete);
