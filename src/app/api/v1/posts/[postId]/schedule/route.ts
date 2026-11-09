import { NextRequest } from 'next/server';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { withIdempotency } from '@/lib/api-v1/idempotency';
import { postDetail } from '@/lib/api-v1/post-result';
import { sendRefusalBody } from '@/lib/api-v1/commit-refusals';
import { loadOwnPost, parseScheduledFor, readTikTokSettings, sendStoredPost } from '@/lib/api-v1/send';
import { withApiRequestAnalytics } from '@/lib/api-v1/request-analytics';
import { isNextSlot, resolveNextSlot } from '@/lib/posts/next-slot';

/**
 * `POST /api/v1/posts/{id}/schedule` `{scheduledFor}` — schedule a stored post.
 *
 * MCP `schedule_post`: the agent's `schedule-post` sequence
 * (`scheduleStoredPost`: the dispatch guards, the Pinterest board, then
 * `schedulePostById`, which commits against the plan, the daily cap and the
 * posting guards, mints the task and replaces an older one). A post already
 * scheduled moves to the new time. 202; poll `GET /api/v1/posts/{id}`.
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

    const body = (await request
      .json()
      // error-reporting: log-only — a body that will not parse is the caller's
      // mistake, answered by the 400 below.
      .catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return apiError(400, 'invalid_request_error', 'invalid_body', 'Body must be a JSON object: `{"scheduledFor": "..."}`.', undefined, headers);
    }
    const nextSlot = isNextSlot(body.scheduledFor);
    const when = nextSlot ? null : await parseScheduledFor(body, ownerId);
    if (when && !when.ok) return apiError(400, 'invalid_request_error', when.code, when.message, 'scheduledFor', headers);
    const tiktok = readTikTokSettings(body, 'post');
    if (!tiktok.ok) return apiError(400, 'invalid_request_error', 'invalid_option', tiktok.message, 'tiktokSettings', headers);

    const { postId } = await params;
    const snap = await loadOwnPost(postId, ownerId);
    if (!snap) {
      return apiError(404, 'invalid_request_error', 'post_not_found', `No post \`${postId}\` on this account.`, undefined, headers);
    }

    return await withIdempotency(request, ownerId, { postId, action: 'schedule', ...body }, headers, async () => {
      let at: Date
      let slot: unknown
      if (when) at = when.at
      else {
        const data = snap.data() as Record<string, unknown>
        const next = await resolveNextSlot({
          workspaceId: String(data.workspaceId ?? ''),
          accountId: typeof data.accountId === 'string' ? data.accountId : undefined,
          platform: typeof data.platform === 'string' ? data.platform : undefined,
          postId,
          fallback: true,
        })
        if (!next.ok) {
          // error-reporting: log-only — no slot set or none free: the user's settings, refused with a code.
          const error =
            next.code === 'no_free_slot'
              ? { type: 'invalid_request_error', code: 'no_free_slot', message: next.message, param: 'scheduledFor' }
              : { type: 'invalid_request_error', code: 'no_posting_slots', message: next.message, param: 'scheduledFor' }
          return { status: 409, body: { error } }
        }
        at = next.at
        slot = next.fallback ? { ...next.slot, fallback: next.fallback } : next.slot
      }
      const sent = await sendStoredPost(snap, { kind: 'schedule', at, tiktokSettings: tiktok.settings, actorId: ownerId! });
      if (!sent.ok) {
        // error-reporting: log-only — a product refusal, answered with its code.
        return { status: sent.refusal.status, body: sendRefusalBody(sent.refusal) };
      }
      const fresh = (await snap.ref.get()).data() as Record<string, unknown>;
      return { status: 202, body: { ...(await postDetail(postId, fresh)), retried: false, ...(slot ? { slot } : {}) } };
    });
  } catch (error) {
    return apiServerError(error, 'api.v1.posts.schedule', ownerId);
  }
}

export const POST = withApiRequestAnalytics('POST /v1/posts/{postId}/schedule', handlePost);
