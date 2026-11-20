import { NextRequest, NextResponse } from 'next/server';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { mediaListProblem, setOnePostMedia } from '@/lib/api-v1/post-media';
import { withApiRequestAnalytics } from '@/lib/api-v1/request-analytics';

type Json = Record<string, unknown>;

/**
 * `PUT /api/v1/posts/{id}/media` — set a post's media, in order.
 *
 * The set itself is `setOnePostMedia` (`src/lib/api-v1/post-media.ts`), which
 * `PUT /api/v1/posts/media` runs for each of its entries: MCP `attach_media`,
 * so the list becomes exactly `media` (reordered, trimmed, or `[]` to clear
 * it), each a library media id or URL.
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
    const malformed = mediaListProblem(body.media);
    if (malformed) return NextResponse.json(malformed.body, { status: malformed.status, headers });

    const { postId } = await params;
    const answer = await setOnePostMedia({ ownerId, postId, media: body.media as string[] });
    return NextResponse.json(answer.body, { status: answer.status, headers });
  } catch (error) {
    return apiServerError(error, 'api.v1.posts.media', ownerId);
  }
}

export const PUT = withApiRequestAnalytics('PUT /v1/posts/{postId}/media', handlePut);
