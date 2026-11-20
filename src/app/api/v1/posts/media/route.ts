import { NextRequest, NextResponse } from 'next/server';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { readMediaEntries, setPostsMedia } from '@/lib/api-v1/media-batch';
import { withApiRequestAnalytics } from '@/lib/api-v1/request-analytics';

/**
 * `PUT /api/v1/posts/media` `{updates: [{postId, media}]}` — set the media of
 * several posts, each its own list.
 *
 * MCP `attach_media(updates=…)`: every entry is `PUT /api/v1/posts/{id}/media`
 * for that post (`setOnePostMedia`), answered alone, at most 25. One request
 * against the rate limit.
 *
 * `media`, as the one-post endpoint. A PUT sets the same lists however often
 * it is sent, so it needs no Idempotency-Key and does not read one.
 */
async function handlePut(request: NextRequest) {
  let ownerId: string | undefined;

  try {
    const auth = await authenticateApiV1(request, { scope: 'media' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);

    const body = (await request
      .json()
      // error-reporting: log-only — a body that will not parse names no
      // posts: refused as invalid_body, no media changed.
      .catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return apiError(400, 'invalid_request_error', 'invalid_body', 'Body must be a JSON object: `{"updates": [{"postId": "...", "media": [...]}]}`.', undefined, headers);
    }
    const read = readMediaEntries(body);
    if (!read.ok) return apiError(400, 'invalid_request_error', read.code, read.message, read.param, headers);

    const answer = await setPostsMedia(read.entries, ownerId);
    return NextResponse.json(answer.body, { status: answer.status, headers });
  } catch (error) {
    return apiServerError(error, 'api.v1.posts.media_batch', ownerId);
  }
}

export const PUT = withApiRequestAnalytics('PUT /v1/posts/media', handlePut);
