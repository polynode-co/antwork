import { NextRequest } from 'next/server';
import type { DocumentSnapshot } from 'firebase-admin/firestore';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { withIdempotency } from '@/lib/api-v1/idempotency';
import { campaignTikTokSettings, loadOwnPost, publishPosts, readTikTokSettings } from '@/lib/api-v1/send';
import { readPostIds } from '@/lib/api-v1/post-ids-batch';
import { MAX_BATCH_PUBLISH } from '@/lib/api-v1/batch-limits';
import { withApiRequestAnalytics } from '@/lib/api-v1/request-analytics';

/**
 * `POST /api/v1/posts/publish` `{postIds}` — send several stored posts now.
 *
 * MCP `publish_post(post_ids=…)`: each post through the one-post publish
 * (`sendStoredPost`: the account check, the dispatch guards, a failed post
 * retried), answered alone. An id that is not the caller's post, or a refused
 * post, is its own row and the rest still go. One request against the rate
 * limit, whatever the number of posts.
 *
 * The campaign sends' answer: a `post_result` per post, 202 when any was
 * accepted, 400 with the first reason when none was. Poll each accepted post
 * with `GET /api/v1/posts/{id}`, or all of them with `GET /api/v1/posts?ids=`.
 */
async function handlePost(request: NextRequest) {
  let ownerId: string | undefined;

  try {
    const auth = await authenticateApiV1(request, { scope: 'publish' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);

    const body = (await request
      .json()
      // error-reporting: log-only — a batch publish with no readable body names
      // no posts: refused as invalid_body, nothing queued.
      .catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return apiError(400, 'invalid_request_error', 'invalid_body', 'Body must be a JSON object: `{"postIds": ["..."]}`.', undefined, headers);
    }
    const ids = readPostIds(body.postIds, MAX_BATCH_PUBLISH, 'postIds');
    if (!ids.ok) return apiError(400, 'invalid_request_error', ids.code, ids.message, ids.param, headers);
    const tiktok = readTikTokSettings(body);
    if (!tiktok.ok) return apiError(400, 'invalid_request_error', 'invalid_option', tiktok.message, 'tiktokSettings', headers);

    const snaps = await Promise.all(ids.ids.map((id) => loadOwnPost(id, ownerId!)));
    const found = snaps.filter((snap): snap is DocumentSnapshot => snap !== null);
    const perPost = campaignTikTokSettings(found, tiktok.settings, 'batch');
    if (!perPost.ok) return apiError(400, 'invalid_request_error', 'invalid_option', perPost.message, 'tiktokSettings', headers);

    const key = { postIds: ids.ids, action: 'publish', ...(tiktok.settings ? { tiktokSettings: tiktok.settings } : {}) };
    return await withIdempotency(request, ownerId, key, headers, () => publishPosts(ids.ids, snaps, perPost.settings, ownerId!));
  } catch (error) {
    return apiServerError(error, 'api.v1.posts.publish_batch', ownerId);
  }
}

export const POST = withApiRequestAnalytics('POST /v1/posts/publish', handlePost);
