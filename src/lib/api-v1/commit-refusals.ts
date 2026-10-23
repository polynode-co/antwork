import { PostQuotaExceededError } from '@/lib/posts/commit-post';
import { dailyCapCode, dailyCapMessage, isDailyCapRefusal } from '@/lib/posts/daily-cap';
import { isPostingGuardRefusal, postingGuardMessage } from '@/lib/posts/posting-guards';
import type { SendRefusalKind } from '@/lib/posts/publish-post';
import { publicRefusalCode } from './refusal-codes';

/**
 * Why the engine would not send a post, in the API's codes, for the endpoints
 * that act on one stored post (`PATCH /posts/{id}` moving its time, and the
 * publish and schedule endpoints).
 *
 * Two kinds, two statuses:
 *
 * - **the post** breaks a platform rule (`dispatchRefusal`: over the limit,
 *   media missing, no TikTok audience; a Pinterest pin with no board): 400,
 *   the reason in the code, the same name `POST /posts` gives it per target;
 * - **the account or the plan** has no room (`commitPost`: the plan's quota,
 *   the daily cap, the scheduled queue, a duplicate, too close to the last
 *   post): 409. Nothing about the post is wrong; the state it would join is.
 *
 * Every code is a documented rejection reason, so a caller branching on
 * `post_result.reason` from a create branches on the same words here.
 */
export interface SendRefusal {
  status: 400 | 409;
  code: string;
  message: string;
  /**
   * `tiktok_choices_needed`: what to ask the user (`tiktokChoices`), the
   * `problems` with settings that were sent, and the composer's `settingsUrl`.
   */
  details?: Record<string, unknown>;
}

/** The TikTok fields a refusal carries into the API's error body. */
const TIKTOK_DETAIL_KEYS = ['tiktokChoices', 'problems', 'settingsUrl'] as const;

/** A `dispatchRefusal` / `assessPost` payload (`{error, message}`), as the API answers it. */
export function guardRefusal(refusal: Record<string, unknown>): SendRefusal {
  const answer: SendRefusal = {
    status: 400,
    code: publicRefusalCode(refusal as { error?: unknown }),
    message: typeof refusal.message === 'string' ? refusal.message : String(refusal.error ?? 'This post cannot be sent.'),
  };
  if (refusal.tiktokChoices) {
    answer.details = Object.fromEntries(
      TIKTOK_DETAIL_KEYS.filter((k) => refusal[k] !== undefined).map((k) => [k, refusal[k]]),
    );
  }
  return answer;
}

/** A send refusal as the API's error body. */
export function sendRefusalBody(refusal: SendRefusal): { error: Record<string, unknown> } {
  return { error: { type: 'invalid_request_error', code: refusal.code, message: refusal.message, ...(refusal.details ?? {}) } };
}

/** A refusal `commitPost` throws, as the API answers it; null for anything else (rethrow it). */
export function commitRefusal(error: unknown): SendRefusal | null {
  if (error instanceof PostQuotaExceededError) {
    return {
      status: 409,
      code: 'quota_exceeded',
      message: `You've used all ${error.quota.limit} posts on the ${error.quota.plan} plan for this cycle, which ends ${error.quota.cycle.end.toISOString()}. Upgrade, or delete a scheduled post to free a slot.`,
    };
  }
  if (isDailyCapRefusal(error)) return { status: 409, code: dailyCapCode(error), message: dailyCapMessage(error) };
  if (isPostingGuardRefusal(error)) return { status: 409, code: error.code, message: postingGuardMessage(error) };
  return null;
}

/** A `publishPostById` / `scheduleStoredPost` refusal, as the API answers it. */
export function sendRefusal(refusal: SendRefusalKind): SendRefusal {
  switch (refusal.kind) {
    case 'published':
      return {
        status: 409,
        code: 'post_already_published',
        message: 'This post is already published. To publish this content again, create a new post.',
      };
    case 'not_bound':
      return { status: 400, code: 'account_unresolved', message: 'This post is not bound to an account; set one with PATCH /api/v1/posts/{id}.' };
    case 'dispatch':
      return guardRefusal(refusal.refusal);
    case 'pinterest_board':
      return { status: 400, code: 'pinterest_board_required', message: refusal.message };
    case 'commit':
      return commitRefusal(refusal.error)!;
  }
}
