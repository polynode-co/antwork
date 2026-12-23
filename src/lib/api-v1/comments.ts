import type { NextResponse } from 'next/server';
import type { CommentsRefusal } from '@/lib/comments/service';
import { apiError, type ApiErrorBody } from './errors';

/** The plan refusal in API words: the MCP `message` is written for a model. */
function planMessage(r: CommentsRefusal): string {
  return `Comments are part of every paid plan, and this workspace's owner is on Free. Upgrade: ${r.upgradeUrl ?? ''}`.trim();
}

/** The engine's `account_not_found` in API words: the MCP one names an MCP tool in `nextStep`. */
const UNKNOWN_ACCOUNT_MESSAGE = 'No such social account on your account. GET /accounts lists them.';

/**
 * A comments refusal (`src/lib/comments/service.ts`) in the `/api/v1`
 * envelope. One literal `apiError` per code, so `api-docs-sync.test.ts` reads
 * every code this surface can answer with.
 */
export function commentsRefusal(r: CommentsRefusal, headers: Record<string, string>): NextResponse<ApiErrorBody> {
  switch (r.code) {
    case 'post_not_found':
      return apiError(404, 'invalid_request_error', 'post_not_found', r.message, undefined, headers);
    case 'account_not_found':
      return apiError(404, 'invalid_request_error', 'account_not_found', UNKNOWN_ACCOUNT_MESSAGE, undefined, headers);
    case 'not_own_post':
      return apiError(404, 'invalid_request_error', 'not_own_post', r.message, 'platformPostId', headers);
    case 'comments_requires_upgrade':
      return apiError(402, 'permission_error', 'comments_requires_upgrade', planMessage(r), undefined, headers);
    case 'not_published':
      return apiError(409, 'invalid_request_error', 'not_published', r.message, undefined, headers);
    case 'comments_unsupported':
      return apiError(409, 'invalid_request_error', 'comments_unsupported', r.message, undefined, headers);
    case 'reconnect_for_comments':
      return apiError(409, 'invalid_request_error', 'reconnect_for_comments', r.message, undefined, headers);
    case 'account_inactive':
      return apiError(409, 'invalid_request_error', 'account_inactive', r.message, undefined, headers);
    case 'invalid_text':
      return apiError(400, 'invalid_request_error', 'invalid_text', r.message, 'text', headers);
    case 'platform_error':
      return apiError(502, 'api_error', 'platform_error', r.message, undefined, headers);
    case 'youtube_not_available_via_api':
      return apiError(403, 'permission_error', 'youtube_not_available_via_api', r.message, undefined, headers);
    case 'youtube_consent_needed':
      // MCP only: the API never reaches YouTube, so it answers the code above first.
      return apiError(403, 'permission_error', 'youtube_not_available_via_api', r.message, undefined, headers);
  }
}

/** The body of a refusal, for an idempotent answer that has to be stored. */
export function commentsRefusalBody(r: CommentsRefusal): { status: number; body: ApiErrorBody } {
  const type =
    r.code === 'platform_error'
      ? 'api_error'
      : r.code === 'comments_requires_upgrade' || r.code === 'youtube_not_available_via_api'
        ? 'permission_error'
        : 'invalid_request_error';
  return {
    status: r.status,
    body: {
      error: {
        type,
        code: r.code,
        message: r.code === 'comments_requires_upgrade' ? planMessage(r) : r.code === 'account_not_found' ? UNKNOWN_ACCOUNT_MESSAGE : r.message,
        ...(r.code === 'invalid_text' ? { param: 'text' } : r.code === 'not_own_post' ? { param: 'platformPostId' } : {}),
      },
    },
  };
}
