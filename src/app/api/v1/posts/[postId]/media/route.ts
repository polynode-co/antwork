import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { postDetail } from '@/lib/api-v1/post-result';
import { attachMedia } from '@/lib/posts/attach-media';
import { resolveMediaRefs } from '@/lib/media/library';
import { editRefusal } from '@/lib/posts/update-post';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { withApiRequestAnalytics } from '@/lib/api-v1/request-analytics';
import { isDocumentId } from '@/lib/firestore-ids';

/** Files one post can carry, whatever the platform: the largest carousel (Instagram, 10) with room. */
const MAX_POST_MEDIA = 20;

type Json = Record<string, unknown>;

/**
 * `PUT /api/v1/posts/{id}/media` — set a post's media, in order.
 *
 * MCP `attach_media`: `attachMedia` in `replace` mode, so the list becomes
 * exactly `media` (reordered, trimmed, or `[]` to clear it), each a library
 * media id or URL. Each file must be one this workspace's library holds; a URL already on the post is always
 * accepted, so reordering an older post never fails on its own media.
 *
 * Needs the `media` scope. A PUT sets the same list however often it is sent,
 * so it needs no Idempotency-Key and does not read one.
 */
async function handlePut(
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
      // error-reporting: log-only — a body that will not parse is the caller's
      // mistake, answered by the 400 below.
      .catch(() => null)) as Json | null;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return apiError(400, 'invalid_request_error', 'invalid_body', 'Body must be a JSON object: `{"media": [...]}`.', undefined, headers);
    }
    const media = body.media;
    if (!Array.isArray(media) || media.some((m) => typeof m !== 'string' || !m)) {
      return apiError(400, 'invalid_request_error', 'invalid_media', '`media` must be an array of media ids or URLs; `[]` clears it.', 'media', headers);
    }
    if (media.length > MAX_POST_MEDIA) {
      return apiError(400, 'invalid_request_error', 'invalid_media', `A post carries at most ${MAX_POST_MEDIA} files.`, 'media', headers);
    }

    const { postId } = await params;
    const snap = isDocumentId(postId) ? await getAdminDb().collection('posts').doc(postId).get() : null;
    const post = snap?.exists ? (snap.data() as Json) : undefined;
    if (!post || post.deletedAt || !(await isWorkspaceMember(ownerId, String(post.workspaceId ?? '')))) {
      return apiError(404, 'invalid_request_error', 'post_not_found', `No post \`${postId}\` on this account.`, undefined, headers);
    }
    // The same rule as PATCH: once any platform has it, a change would not reach it.
    const notEditable = editRefusal(post);
    if (notEditable?.kind === 'published') {
      return apiError(
        409,
        'invalid_request_error',
        'post_already_published',
        'This post is already published; its media cannot change.',
        undefined,
        headers,
      );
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
    // A library id becomes its item's URL, in place.
    const resolved = await resolveMediaRefs(workspaceId, media as string[]);
    if (!resolved.ok) {
      return apiError(
        400,
        'invalid_request_error',
        'media_not_found',
        `No media \`${resolved.missing[0]}\` in this workspace's library. List it with GET /api/v1/media.`,
        'media',
        headers,
      );
    }
    const outcome = await attachMedia({
      postIds: [postId],
      urls: resolved.urls,
      mode: 'replace',
      actorId: ownerId,
      workspaceId,
    });
    if (!outcome.ok) {
      // error-reporting: log-only — a file outside this workspace's library:
      // the caller uploads it first (POST /api/v1/media).
      return apiError(
        400,
        'invalid_request_error',
        'media_not_in_library',
        `Not in this workspace's media library: ${outcome.refusal.notInLibrary.join(', ')}.`,
        'media',
        headers,
      );
    }
    const missed = outcome.notAttached[0];
    if (missed?.reason === 'post_already_published') {
      return apiError(409, 'invalid_request_error', 'post_already_published', missed.message, undefined, headers);
    }
    if (missed?.reason === 'post_not_found') {
      return apiError(404, 'invalid_request_error', 'post_not_found', `No post \`${postId}\` on this account.`, undefined, headers);
    }
    if (missed) {
      // `attachMedia` reported the failed write already.
      return apiError(500, 'api_error', 'internal_error', 'Something went wrong on our end.', undefined, headers);
    }

    const fresh = (await getAdminDb().collection('posts').doc(postId).get()).data() as Json;
    return NextResponse.json(
      {
        ...(await postDetail(postId, fresh)),
        // Instagram shows media it has seen on the account before to fewer people.
        ...(outcome.originalityWarning ? { originalityWarning: outcome.originalityWarning } : {}),
      },
      { headers },
    );
  } catch (error) {
    return apiServerError(error, 'api.v1.posts.media', ownerId);
  }
}

export const PUT = withApiRequestAnalytics('PUT /v1/posts/{postId}/media', handlePut);
