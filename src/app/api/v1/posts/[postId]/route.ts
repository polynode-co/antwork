import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { serializePost } from '@/lib/api-v1/serialize';
import { deletePostWithCascade } from '@/lib/posts/delete-post';
import { postReadiness, postResultLinks } from '@/lib/api-v1/post-result';
import { dispatchText } from '@/lib/posts/post-readiness';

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
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ postId: string }> },
) {
  let ownerId: string | undefined;

  try {
    const auth = await authenticateApiV1(request, { scope: 'read' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;

    const { postId } = await params;
    const snap = await getAdminDb().collection('posts').doc(postId).get();
    const data = snap.exists ? (snap.data() as Record<string, unknown>) : undefined;

    // Soft-deleted posts are gone as far as the API is concerned. The document
    // survives for analytics; that is not the caller's concern.
    if (!data || data.ownerId !== ownerId || data.deletedAt) {
      return apiError(404, 'invalid_request_error', 'post_not_found', `No post \`${postId}\` on this account.`);
    }

    // What it still needs before it can publish, and where a person fixes
    // what the API cannot (a TikTok audience, a Pinterest board): the same
    // `readiness` and links a created `post_result` carries, from the same
    // helpers. A published post needs nothing, so its readiness is null.
    const workspaceId = String(data.workspaceId ?? '');
    const content = (data.content as Record<string, unknown> | undefined) ?? {};
    const platform = typeof data.platform === 'string' ? data.platform : '';
    const accountId = typeof data.accountId === 'string' ? data.accountId : '';
    const readiness =
      data.status !== 'published' && platform && accountId
        ? await postReadiness({
            postId,
            workspaceId,
            platform,
            accountId,
            text: dispatchText({ platform, content: content as never }),
            mediaUrls: Array.isArray(content.mediaUrls) ? (content.mediaUrls as string[]) : [],
            platformMetadata: data.platformMetadata,
            userTags: content.userTags,
          })
        : null;
    return NextResponse.json(
      { ...serializePost(postId, data), readiness, ...postResultLinks(workspaceId, postId) },
      { headers: rateLimitHeaders(auth.rateLimit) },
    );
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
export async function DELETE(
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
    const snap = await getAdminDb().collection('posts').doc(postId).get();
    const data = snap.exists ? (snap.data() as Record<string, unknown>) : undefined;

    // Ownership is checked here rather than left to the helper, so a post
    // belonging to someone else is indistinguishable from one that is gone.
    if (!data || data.ownerId !== ownerId || data.deletedAt) {
      return apiError(
        404,
        'invalid_request_error',
        'post_not_found',
        `No post \`${postId}\` on this account.`,
        undefined,
        headers,
      );
    }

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
