import type { NextResponse } from 'next/server';
import type { CommentsRefusal } from '@/lib/comments/service';
import { apiError, type ApiErrorBody } from './errors';

/**
 * A comments refusal (`src/lib/comments/service.ts`) in the `/api/v1`
 * envelope. One literal `apiError` per code, so `api-docs-sync.test.ts` reads
 * every code this surface can answer with.
 */
export function commentsRefusal(r: CommentsRefusal, headers: Record<string, string>): NextResponse<ApiErrorBody> {
  switch (r.code) {
    case 'post_not_found':
      return apiError(404, 'invalid_request_error', 'post_not_found', r.message, undefined, headers);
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
  }
}

/** The body of a refusal, for an idempotent answer that has to be stored. */
export function commentsRefusalBody(r: CommentsRefusal): { status: number; body: ApiErrorBody } {
  const type = r.code === 'platform_error' ? 'api_error' : 'invalid_request_error';
  return {
    status: r.status,
    body: { error: { type, code: r.code, message: r.message, ...(r.code === 'invalid_text' ? { param: 'text' } : {}) } },
  };
}
