import { NextRequest, NextResponse } from 'next/server';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { postDetail } from '@/lib/api-v1/post-result';
import { loadOwnPost } from '@/lib/api-v1/send';
import { unschedulePostById } from '@/lib/posts/unschedule-post';
import { withApiRequestAnalytics } from '@/lib/api-v1/request-analytics';

/**
 * `POST /api/v1/posts/{id}/unschedule` — move a scheduled post back to draft.
 *
 * The agent's `unschedule-post` route: `unschedulePostById` cancels the Cloud
 * Task (a status write alone would leave it to publish at the old time) and
 * sets `draft`. The quota is not refunded, as in the web app. A post that is
 * not scheduled is already where the caller wants it: a 200, nothing changed.
 * `PATCH /api/v1/posts/{id}` with `status: "draft"` does the same alongside an
 * edit.
 *
 * `write`, not `publish`: it only takes work out of the queue, the rule MCP
 * `update_post(status="draft")` and the PATCH follow. Synchronous, so a 200
 * with the post rather than a 202.
 */
async function handlePost(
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
    const snap = await loadOwnPost(postId, ownerId);
    if (!snap) {
      return apiError(404, 'invalid_request_error', 'post_not_found', `No post \`${postId}\` on this account.`, undefined, headers);
    }
    const post = snap.data() as Record<string, unknown>;
    if (post.status === 'published') {
      return apiError(
        409,
        'invalid_request_error',
        'post_already_published',
        'This post is already published, so it cannot be moved back to draft.',
        undefined,
        headers,
      );
    }

    const unscheduled = post.status === 'scheduled';
    if (unscheduled) await unschedulePostById(postId, post);
    const fresh = (await snap.ref.get()).data() as Record<string, unknown>;
    return NextResponse.json({ ...(await postDetail(postId, fresh)), unscheduled }, { headers });
  } catch (error) {
    return apiServerError(error, 'api.v1.posts.unschedule', ownerId);
  }
}

export const POST = withApiRequestAnalytics('POST /v1/posts/{postId}/unschedule', handlePost);
