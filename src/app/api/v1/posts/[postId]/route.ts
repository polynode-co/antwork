import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { serializePost } from '@/lib/api-v1/serialize';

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

    return NextResponse.json(serializePost(postId, data), { headers: rateLimitHeaders(auth.rateLimit) });
  } catch (error) {
    return apiServerError(error, 'api.v1.posts.get', ownerId);
  }
}
