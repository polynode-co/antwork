import { NextRequest } from 'next/server';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { withIdempotency } from '@/lib/api-v1/idempotency';
import { loadOwnPost, readTikTokSettings } from '@/lib/api-v1/send';
import { readScheduleEntries, schedulePosts } from '@/lib/api-v1/schedule-batch';
import { withApiRequestAnalytics } from '@/lib/api-v1/request-analytics';

/**
 * `POST /api/v1/posts/schedule` — schedule several stored posts.
 *
 * `{postIds, scheduledFor}` puts them all at one time (or each in its
 * account's next free slot with `"next_slot"`); `{schedules: [{postId,
 * scheduledFor}]}` gives each its own. At most 25 posts either way.
 *
 * MCP `schedule_post(schedules=…)`: each entry is the one-post schedule,
 * answered alone, and the batch is held to its final layout (`schedulePosts`),
 * so a run of scheduled posts can be moved in one call. One request against
 * the rate limit, so scheduling many posts does not spend the limit one post
 * at a time.
 *
 * The campaign sends' answer: a `post_result` per post in the order given,
 * with `scheduledFor` on the accepted ones, 202 when any was accepted, 400
 * with the first reason when none was.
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
      // error-reporting: log-only — a schedule batch with no readable body
      // names no posts and no time: refused as invalid_body, nothing committed.
      .catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return apiError(
        400,
        'invalid_request_error',
        'invalid_body',
        'Body must be a JSON object: `{"postIds": ["..."], "scheduledFor": "..."}` or `{"schedules": [{"postId": "...", "scheduledFor": "..."}]}`.',
        undefined,
        headers,
      );
    }
    const read = readScheduleEntries(body);
    if (!read.ok) return apiError(400, 'invalid_request_error', read.code, read.message, read.param, headers);
    const tiktok = readTikTokSettings(body);
    if (!tiktok.ok) return apiError(400, 'invalid_request_error', 'invalid_option', tiktok.message, 'tiktokSettings', headers);

    const snaps = await Promise.all(read.entries.map((entry) => loadOwnPost(entry.postId, ownerId!)));

    return await withIdempotency(request, ownerId, { action: 'schedule_batch', ...body }, headers, async () => {
      const answer = await schedulePosts(read.entries, snaps, tiktok.settings, ownerId!, read.param);
      if ('ok' in answer) {
        // error-reporting: log-only — one TikTok answer for two TikTok accounts: refused, nothing scheduled.
        return { status: 400, body: { error: { type: 'invalid_request_error', code: answer.code, message: answer.message, param: answer.param } } };
      }
      return answer;
    });
  } catch (error) {
    return apiServerError(error, 'api.v1.posts.schedule_batch', ownerId);
  }
}

export const POST = withApiRequestAnalytics('POST /v1/posts/schedule', handlePost);
