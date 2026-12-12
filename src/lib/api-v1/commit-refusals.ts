import { PostQuotaExceededError } from '@/lib/posts/commit-post';
import { isLaterCycle } from '@/lib/posts/post-quota-wording';
import { dailyCapCode, dailyCapMessage, isDailyCapRefusal } from '@/lib/posts/daily-cap';
import { isPostingGuardRefusal, postingGuardMessage } from '@/lib/posts/posting-guards';
import type { SendRefusalKind } from '@/lib/posts/publish-post';
import { resumeCheckoutUrl, type AccountIssue } from '@/lib/posts/account-guard';
import { publicRefusalCode } from './refusal-codes';
import { apiErrorDocUrl } from '@/lib/troubleshooting-links';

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
  status: 400 | 403 | 409;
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

/**
 * `accountIssues`' answer for a post's account, as the API answers it; null
 * when the account can post. The same check MCP's send runs first
 * (`account-guard.ts`), in the API's own words: the agent's sentences name
 * MCP tools, and its `reauthUrl` is a signed handoff for a chat. A program
 * gets the Connections page instead, where the user fixes it.
 */
export function accountRefusal(issues: AccountIssue[], workspaceId: string): SendRefusal | null {
  const issue = issues[0];
  if (!issue) return null;
  const connectionsUrl = resumeCheckoutUrl(workspaceId);
  const name = String(issue.accountName || issue.accountHandle || issue.accountId || 'This account');
  switch (issue.issue) {
    case 'pending_payment':
      return {
        status: 409,
        code: 'account_pending_payment',
        message: `${name} was connected beyond the plan's free account allowance and is waiting on payment. It cannot post until checkout is finished in Antwork.`,
        details: { connectionsUrl },
      };
    case 'needs_reconnect':
      return {
        status: 409,
        code: 'token_invalid',
        message: `${name}'s connection has expired. Reconnect it in Antwork before sending.`,
        details: { connectionsUrl },
      };
    case 'account_not_connected':
      return {
        status: 400,
        code: 'account_unresolved',
        message: 'This post\'s account is not connected to its workspace any more; set another with PATCH /api/v1/posts/{id}.',
      };
  }
}

/** A send refusal as the API's error body. */
export function sendRefusalBody(refusal: SendRefusal): { error: Record<string, unknown> } {
  return {
    error: {
      type: 'invalid_request_error',
      code: refusal.code,
      message: refusal.message,
      ...apiErrorDocUrl(refusal.code),
      ...(refusal.details ?? {}),
    },
  };
}

/** A refusal `commitPost` throws, as the API answers it; null for anything else (rethrow it). */
export function commitRefusal(error: unknown): SendRefusal | null {
  if (error instanceof PostQuotaExceededError) {
    return {
      status: 409,
      code: 'quota_exceeded',
      message: isLaterCycle(error.quota)
        ? `All ${error.quota.limit} posts on the ${error.quota.plan} plan are already scheduled for the cycle from ${error.quota.cycle.start.toISOString()} to ${error.quota.cycle.end.toISOString()}, the one this post is dated in. Upgrade, delete a post scheduled in that cycle to free a slot, or date this one in another cycle.`
        : `You've used all ${error.quota.limit} posts on the ${error.quota.plan} plan for this cycle, which ends ${error.quota.cycle.end.toISOString()}. Upgrade, or delete a scheduled post to free a slot.`,
    };
  }
  if (isDailyCapRefusal(error)) return { status: 409, code: dailyCapCode(error), message: dailyCapMessage(error) };
  if (isPostingGuardRefusal(error)) {
    // YouTube is not on the API at all: refused as a permission, not a conflict to wait out.
    const status = error.code === 'youtube_not_available_via_api' ? 403 : 409;
    return { status, code: error.code, message: postingGuardMessage(error) };
  }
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
