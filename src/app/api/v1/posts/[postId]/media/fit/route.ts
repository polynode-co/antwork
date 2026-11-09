import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { postDetail } from '@/lib/api-v1/post-result';
import { FIT_MODES, type FitMode } from '@/lib/media/fit-image';
import { fitPostMedia } from '@/lib/posts/fit-post-media';
import { editRefusal } from '@/lib/posts/update-post';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { withApiRequestAnalytics } from '@/lib/api-v1/request-analytics';
import { isDocumentId } from '@/lib/firestore-ids';

type Json = Record<string, unknown>;

/**
 * `POST /api/v1/posts/{id}/media/fit` — fit the post's images to its
 * platform's aspect ratio.
 *
 * MCP `add_media(fit="crop"|"pad")`, the same `fitPostMedia`
 * (src/lib/posts/fit-post-media.ts): each image the platform refuses for its
 * ratio (`image_aspect_ratio`) is replaced, in place, by a copy fitted to the
 * nearest ratio it takes. `crop` cuts the edges, `pad` adds white bars. The
 * copy is a new library item; the original stays in the library and on any
 * other post. Videos are never touched, and a platform with no ratio rule
 * answers a `fitNotes` entry, not an error.
 *
 * Needs the `media` scope. Fitting the same post twice finds nothing left to
 * fit, so it reads no Idempotency-Key.
 */
async function handlePost(
  request: NextRequest,
  { params }: { params: Promise<{ postId: string }> },
) {
  let ownerId: string | undefined;

  try {
    const auth = await authenticateApiV1(request, { scope: 'media' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);

    const body = (await request
      .json()
      // error-reporting: log-only — unparseable JSON is answered as a missing `mode`, the 400 below.
      .catch(() => null)) as Json | null;
    if (!body || typeof body !== 'object' || Array.isArray(body) || !FIT_MODES.includes(body.mode as FitMode)) {
      return apiError(400, 'invalid_request_error', 'invalid_body', 'Send `{"mode": "crop"}` or `{"mode": "pad"}`.', 'mode', headers);
    }
    const mode = body.mode as FitMode;

    const { postId } = await params;
    const snap = isDocumentId(postId) ? await getAdminDb().collection('posts').doc(postId).get() : null;
    const post = snap?.exists ? (snap.data() as Json) : undefined;
    if (!post || post.deletedAt || !(await isWorkspaceMember(ownerId, String(post.workspaceId ?? '')))) {
      return apiError(404, 'invalid_request_error', 'post_not_found', `No post \`${postId}\` on this account.`, undefined, headers);
    }
    // The same rule as PUT /media: once any platform has it, a change would not reach it.
    const notEditable = editRefusal(post);
    if (notEditable?.kind === 'published') {
      return apiError(409, 'invalid_request_error', 'post_already_published', 'This post is already published; its media cannot change.', undefined, headers);
    }
    if (notEditable) {
      return apiError(
        409,
        'invalid_request_error',
        'post_not_editable',
        `Only a draft, scheduled or failed post can be edited; this one is ${String(notEditable.status)}.`,
        undefined,
        headers,
      );
    }

    const workspaceId = String(post.workspaceId ?? '');
    const outcome = await fitPostMedia({ workspaceId, actorId: ownerId, postIds: [postId], mode });
    if (!outcome.ok) {
      // error-reporting: log-only — a file outside this workspace's library, a product refusal.
      return apiError(
        400,
        'invalid_request_error',
        'media_not_in_library',
        String(outcome.refusal.message ?? "A file on this post is not in this workspace's media library."),
        undefined,
        headers,
      );
    }
    const missed = outcome.notAttached.find((n) => n.postId === postId);
    if (missed?.reason === 'post_already_published') {
      return apiError(409, 'invalid_request_error', 'post_already_published', missed.message, undefined, headers);
    }
    if (missed?.reason === 'post_not_found') {
      return apiError(404, 'invalid_request_error', 'post_not_found', `No post \`${postId}\` on this account.`, undefined, headers);
    }
    if (missed?.reason === 'attach_failed') {
      // `attachMedia` reported the failed write already.
      return apiError(500, 'api_error', 'internal_error', 'Something went wrong on our end.', undefined, headers);
    }

    const fresh = (await getAdminDb().collection('posts').doc(postId).get()).data() as Json;
    return NextResponse.json(
      {
        object: 'post_media_fit',
        mode,
        fitted: outcome.fitted.map(({ postId: _p, ...f }) => f),
        fitNotes: outcome.fitNotes.map(({ postId: _p, ...n }) => n),
        // `publish_blocked`: a scheduled post kept its media, the fitted list would not publish.
        ...(missed ? { notApplied: { reason: missed.reason, message: missed.message, ...(missed.refusal ? { refusal: missed.refusal } : {}) } } : {}),
        ...(outcome.originalityWarning ? { originalityWarning: outcome.originalityWarning } : {}),
        post: await postDetail(postId, fresh),
      },
      { headers },
    );
  } catch (error) {
    return apiServerError(error, 'api.v1.posts.media_fit', ownerId);
  }
}

export const POST = withApiRequestAnalytics('POST /v1/posts/{postId}/media/fit', handlePost);
