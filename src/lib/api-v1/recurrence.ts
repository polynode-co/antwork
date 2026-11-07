import type { NextResponse } from 'next/server';
import { apiError, type ApiErrorBody } from './errors';
import { recurrenceRefusalAnswer, type RecurrenceRefusal, type RecurrenceView } from '@/lib/posts/recurrence/store';

/**
 * A recurrence refusal (`src/lib/posts/recurrence/store.ts`) in the `/api/v1`
 * envelope. Each code is spelled out so `api-docs-sync.test.ts` can see what
 * this surface answers with; the message is the store's.
 */
export function recurrenceRefusal(r: RecurrenceRefusal, headers?: Record<string, string>): NextResponse<ApiErrorBody> {
  const { message } = recurrenceRefusalAnswer(r);
  switch (r.kind) {
    case 'post_not_found':
    case 'forbidden':
      return apiError(404, 'invalid_request_error', 'post_not_found', 'Post not found.', undefined, headers);
    case 'recurrence_not_found':
      return apiError(404, 'invalid_request_error', 'recurrence_not_found', message, undefined, headers);
    case 'requires_upgrade':
      return apiError(402, 'permission_error', 'recurring_requires_upgrade', message, undefined, headers);
    case 'unsupported_platform':
      return apiError(409, 'invalid_request_error', 'recurrence_unsupported_platform', message, undefined, headers);
    case 'not_bound':
      return apiError(409, 'invalid_request_error', 'post_not_bound', message, undefined, headers);
    case 'needs_scheduled_post':
      return apiError(409, 'invalid_request_error', 'repeat_needs_scheduled_post', message, 'repeat', headers);
    case 'invalid':
      return apiError(400, 'invalid_request_error', 'invalid_recurrence', message, undefined, headers);
  }
}

/** The public shape: the store's view with an `object` tag. */
export function recurrenceBody(view: RecurrenceView) {
  return { object: 'recurrence' as const, ...view };
}
