import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { deletePostWithCascade } from '@/lib/posts/delete-post';
import { readPostDetail } from '@/lib/api-v1/read-posts';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { withIdempotency } from '@/lib/api-v1/idempotency';
import { patchBodyProblem, planPatch } from '@/lib/api-v1/patch-post';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { withApiRequestAnalytics } from '@/lib/api-v1/request-analytics';
import { isDocumentId } from '@/lib/firestore-ids';
import { isYouTubePlatform, youtubeOffApi } from '@/lib/api-v1/youtube-off-api';

/**
 * `GET /api/v1/posts/{id}` — the poll target.
 *
 * `POST /api/v1/posts` answers 202 because publishing happens on a Cloud Task
 * minutes or days later, so this is where a caller learns what became of it:
 * `status`, and once the platform has answered, `publishedUrl` or an `error`
 * with the platform's own actionable advice.
 *
 * A post owned by somebody else answers 404, not 403. A 403 would confirm the
 * ID exists to whoever guessed it.
 */
async function handleGet(
  request: NextRequest,
  { params }: { params: Promise<{ postId: string }> },
) {
  let ownerId: string | undefined;

  try {
    const auth = await authenticateApiV1(request, { scope: 'read' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;

    const { postId } = await params;
    // The read `GET /api/v1/posts?ids=` shares (`readPostDetail`): a deleted
    // post or another owner's is missing, a stale published one is read live.
    const detail = await readPostDetail(ownerId, postId);
    if (detail === 'youtube') return youtubeOffApi(rateLimitHeaders(auth.rateLimit));
    if (!detail) {
      return apiError(404, 'invalid_request_error', 'post_not_found', `No post \`${postId}\` on this account.`);
    }
    return NextResponse.json(detail, { headers: rateLimitHeaders(auth.rateLimit) });
  } catch (error) {
    return apiServerError(error, 'api.v1.posts.get', ownerId);
  }
}

/**
 * `DELETE /api/v1/posts/{id}` — cancel or remove a post.
 *
 * Until now a scheduled post could be created through the API and then only
 * stopped from the web app, which is a bad shape for anything automated: the
 * thing that scheduled it could not unschedule it.
 *
 * Delegates to `deletePostWithCascade`, so this gets the behaviour the web and
 * MCP paths already have — the Cloud Task is cancelled, a published post is
 * soft-deleted so its engagement history survives, and a draft is removed
 * outright.
 *
 * **The post on the platform is left alone unless asked.** `?deleteFromPlatform=true`
 * queues deletion of the live post as well, which is irreversible and visible
 * to other people, so it is opt-in rather than the default. Removing a post
 * from Antwork and deleting it from LinkedIn are different intentions and the
 * API should not guess.
 */
async function handleDelete(
  request: NextRequest,
  { params }: { params: Promise<{ postId: string }> },
) {
  let ownerId: string | undefined;

  try {
    const auth = await authenticateApiV1(request, { scope: 'write' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);

    const { postId } = await params;
    const snap = isDocumentId(postId) ? await getAdminDb().collection('posts').doc(postId).get() : null;
    const data = snap?.exists ? (snap.data() as Record<string, unknown>) : undefined;

    // Ownership is checked here rather than left to the helper, so a post
    // belonging to someone else is indistinguishable from one that is gone.
    if (!data || data.deletedAt || !(await isWorkspaceMember(ownerId, String(data.workspaceId ?? '')))) {
      return apiError(
        404,
        'invalid_request_error',
        'post_not_found',
        `No post \`${postId}\` on this account.`,
        undefined,
        headers,
      );
    }

    if (isYouTubePlatform(data.platform)) return youtubeOffApi(headers);

    const deleteFromPlatform =
      new URL(request.url).searchParams.get('deleteFromPlatform') === 'true';

    const result = await deletePostWithCascade(postId, {
      userId: ownerId,
      deleteFromPlatforms: deleteFromPlatform,
    });

    return NextResponse.json(
      {
        object: 'post_deleted',
        id: result.postId,
        // `true` means the document survives for analytics; the post is gone
        // from every read on this API either way.
        softDeleted: result.softDeleted,
        platformDeletionQueuedFor: result.platformDeletionQueuedFor,
        platformDeletionUnsupported: result.platformDeletionUnsupported,
      },
      { headers },
    );
  } catch (error) {
    return apiServerError(error, 'api.v1.posts.delete', ownerId);
  }
}

/**
 * `PATCH /api/v1/posts/{id}` — change a draft, scheduled or failed post.
 *
 * The edit itself is `planPatch` (`src/lib/api-v1/patch-post.ts`), which
 * `PATCH /api/v1/posts` runs for each entry of a batch: the checks, the
 * refusals and the write are there, with what they mean. This handler reads
 * the request and answers it.
 *
 * The write runs under the `Idempotency-Key`, because `newBoardName` creates
 * a Pinterest board, the one change outside Antwork. A refusal before the
 * write, and a published post changed on its network, answer without it.
 */
async function handlePatch(
  request: NextRequest,
  { params }: { params: Promise<{ postId: string }> },
) {
  let ownerId: string | undefined;

  try {
    const auth = await authenticateApiV1(request, { scope: 'write' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);

    const body = (await request
      .json()
      // error-reporting: log-only — a body that will not parse is the caller's
      // mistake, answered by the 400 below.
      .catch(() => null)) as Record<string, unknown> | null;
    const malformed = patchBodyProblem(body);
    if (malformed) return NextResponse.json(malformed.body, { status: malformed.status, headers });

    const { postId } = await params;
    const plan = await planPatch({ ownerId, scopes: auth.principal.scopes, postId, body: body! });
    if (plan.kind === 'answer') return NextResponse.json(plan.answer.body, { status: plan.answer.status, headers });

    // The path is part of the request: one key reused on another post is a
    // different request, not a replay.
    return await withIdempotency(request, ownerId, { postId, action: 'update', ...body }, headers, () => plan.run());
  } catch (error) {
    return apiServerError(error, 'api.v1.posts.update', ownerId);
  }
}

export const GET = withApiRequestAnalytics('GET /v1/posts/{postId}', handleGet);
export const DELETE = withApiRequestAnalytics('DELETE /v1/posts/{postId}', handleDelete);
export const PATCH = withApiRequestAnalytics('PATCH /v1/posts/{postId}', handlePatch);
