import { NextRequest } from 'next/server';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { withIdempotency } from '@/lib/api-v1/idempotency';
import { postDetail } from '@/lib/api-v1/post-result';
import { sendRefusalBody } from '@/lib/api-v1/commit-refusals';
import { loadOwnPost, readTikTokSettings, sendStoredPost } from '@/lib/api-v1/send';
import { withApiRequestAnalytics } from '@/lib/api-v1/request-analytics';

/**
 * `POST /api/v1/posts/{id}/publish` — send a stored post now.
 *
 * MCP `publish_post`, without its wait: `publishPostById` (the agent's
 * `publish-post` route's sequence) commits the post with a delivery time of
 * now and queues its Cloud Task; the answer is a 202 and the caller polls
 * `GET /api/v1/posts/{id}`. A failed post is retried instead (`retried: true`),
 * as `publish_post` on a failed post is.
 *
 * Every refusal is one `POST /api/v1/posts` gives per target, in the same
 * words: the post breaks a platform rule (400), or the plan or the account has
 * no room (409). A TikTok post takes the user's choices for this post as
 * `tiktokSettings` (checked against live creator info); without them, and
 * none chosen in the composer, it is refused with `tiktok_choices_needed` and
 * everything to ask.
 */
async function handlePost(
  request: NextRequest,
  { params }: { params: Promise<{ postId: string }> },
) {
  let ownerId: string | undefined;

  try {
    const auth = await authenticateApiV1(request, { scope: 'publish' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);

    // The body is optional: only a TikTok post's `tiktokSettings` is read.
    const body = await request
      .json()
      // error-reporting: log-only — no body, or one that will not parse, is a publish with no settings.
      .catch(() => null);
    const tiktok = readTikTokSettings(body, 'post');
    if (!tiktok.ok) return apiError(400, 'invalid_request_error', 'invalid_option', tiktok.message, 'tiktokSettings', headers);

    const { postId } = await params;
    const snap = await loadOwnPost(postId, ownerId);
    if (!snap) {
      return apiError(404, 'invalid_request_error', 'post_not_found', `No post \`${postId}\` on this account.`, undefined, headers);
    }

    // The path is part of the request: one key reused on another post is a
    // different request, not a replay.
    const key = { postId, action: 'publish', ...(tiktok.settings ? { tiktokSettings: tiktok.settings } : {}) };
    return await withIdempotency(request, ownerId, key, headers, async () => {
      const sent = await sendStoredPost(snap, { kind: 'publish', tiktokSettings: tiktok.settings, actorId: ownerId! });
      if (!sent.ok) {
        // error-reporting: log-only — a product refusal, answered with its code.
        return { status: sent.refusal.status, body: sendRefusalBody(sent.refusal) };
      }
      const fresh = (await snap.ref.get()).data() as Record<string, unknown>;
      return { status: 202, body: { ...(await postDetail(postId, fresh)), retried: sent.retried } };
    });
  } catch (error) {
    return apiServerError(error, 'api.v1.posts.publish', ownerId);
  }
}

export const POST = withApiRequestAnalytics('POST /v1/posts/{postId}/publish', handlePost);
