import { NextRequest, NextResponse } from 'next/server';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { withApiRequestAnalytics } from '@/lib/api-v1/request-analytics';
import { loadOwnPost } from '@/lib/api-v1/send';
import { recurrenceBody, recurrenceRefusal } from '@/lib/api-v1/recurrence';
import { deleteRecurrence, getRecurrence, setRecurrence } from '@/lib/posts/recurrence/store';
import { isWorkspaceMember } from '@/lib/workspace-access';

/**
 * `GET`, `PUT` and `DELETE /api/v1/posts/{postId}/recurrence`: make a post
 * repeat, or put it in its account's evergreen queue
 * (`src/lib/posts/recurrence/`). PUT takes `repeat` ({every, unit, until?,
 * count?}, or null to stop) or `evergreen` (true / false), with optional
 * `evergreenPerWeek` and `variants`. Paid plans only (402
 * `recurring_requires_upgrade`). Each post made is a normal post, sent
 * through every check a scheduled post gets.
 */
type Ctx = { params: Promise<{ postId: string }> };

async function handleGet(request: NextRequest, { params }: Ctx) {
  let ownerId: string | undefined;
  try {
    const auth = await authenticateApiV1(request, { scope: 'read' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);
    const { postId } = await params;
    if (!(await loadOwnPost(postId, ownerId))) {
      return apiError(404, 'invalid_request_error', 'post_not_found', `No post \`${postId}\` on this account.`, undefined, headers);
    }
    const view = await getRecurrence(postId);
    if (!view) return recurrenceRefusal({ kind: 'recurrence_not_found' }, headers);
    return NextResponse.json(recurrenceBody(view), { headers });
  } catch (error) {
    return apiServerError(error, 'api.v1.posts.recurrence.get', ownerId);
  }
}

async function handlePut(request: NextRequest, { params }: Ctx) {
  let ownerId: string | undefined;
  try {
    const auth = await authenticateApiV1(request, { scope: 'publish' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);
    const body = (await request
      .json()
      // error-reporting: log-only — an unparsable body is the caller's, answered below.
      .catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return apiError(400, 'invalid_request_error', 'invalid_body', 'Body must be a JSON object with `repeat` or `evergreen`.', undefined, headers);
    }
    if (body.evergreen !== undefined && typeof body.evergreen !== 'boolean') {
      return apiError(400, 'invalid_request_error', 'invalid_body', '`evergreen` must be true or false.', 'evergreen', headers);
    }
    const { postId } = await params;
    const snap = await loadOwnPost(postId, ownerId);
    if (!snap) {
      return apiError(404, 'invalid_request_error', 'post_not_found', `No post \`${postId}\` on this account.`, undefined, headers);
    }
    const post = snap.data() as Record<string, unknown>;
    const outcome = await setRecurrence({
      postId,
      actorId: ownerId,
      workspaceId: String(post.workspaceId ?? ''),
      post,
      ...('repeat' in body ? { repeat: body.repeat } : {}),
      ...(typeof body.evergreen === 'boolean' ? { evergreen: body.evergreen } : {}),
      ...('evergreenPerWeek' in body ? { evergreenPerWeek: body.evergreenPerWeek } : {}),
      ...('variants' in body ? { variants: body.variants } : {}),
      surface: 'api',
    });
    if (!outcome.ok) return recurrenceRefusal(outcome.refusal, headers);
    if (!outcome.recurrence) {
      return NextResponse.json({ object: 'recurrence_deleted', id: postId, deleted: true }, { headers });
    }
    return NextResponse.json(recurrenceBody(outcome.recurrence), { headers });
  } catch (error) {
    return apiServerError(error, 'api.v1.posts.recurrence.set', ownerId);
  }
}

async function handleDelete(request: NextRequest, { params }: Ctx) {
  let ownerId: string | undefined;
  try {
    const auth = await authenticateApiV1(request, { scope: 'publish' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);
    const { postId } = await params;
    const view = await getRecurrence(postId);
    // By the recurrence's own workspace, so it can be stopped after its source
    // post was deleted; the key's owner must belong to it.
    if (!view || !(await isWorkspaceMember(ownerId, view.workspaceId))) {
      return recurrenceRefusal({ kind: 'recurrence_not_found' }, headers);
    }
    const outcome = await deleteRecurrence({ id: postId, actorId: ownerId, workspaceId: view.workspaceId });
    if (!outcome.ok) return recurrenceRefusal(outcome.refusal, headers);
    return NextResponse.json({ object: 'recurrence_deleted', id: postId, deleted: true }, { headers });
  } catch (error) {
    return apiServerError(error, 'api.v1.posts.recurrence.delete', ownerId);
  }
}

export const GET = withApiRequestAnalytics('GET /v1/posts/{postId}/recurrence', handleGet);
export const PUT = withApiRequestAnalytics('PUT /v1/posts/{postId}/recurrence', handlePut);
export const DELETE = withApiRequestAnalytics('DELETE /v1/posts/{postId}/recurrence', handleDelete);
