import type { NextResponse } from 'next/server';
import { apiError, type ApiErrorBody } from './errors';
import type { WebhookRefusal } from '@/lib/webhooks/endpoints';

/**
 * A `src/lib/webhooks/endpoints.ts` refusal in the `/api/v1` envelope. Each
 * code is spelled out so `api-docs-sync.test.ts` can see what this surface
 * answers with.
 */
export function webhookRefusal(r: WebhookRefusal, headers?: Record<string, string>): NextResponse<ApiErrorBody> {
  switch (r.code) {
    case 'webhook_not_found':
      return apiError(404, 'invalid_request_error', 'webhook_not_found', r.message, r.param, headers);
    case 'workspace_not_found':
      return apiError(404, 'invalid_request_error', 'workspace_not_found', r.message, r.param, headers);
    case 'role_forbidden':
      return apiError(403, 'permission_error', 'role_forbidden', r.message, r.param, headers);
    case 'invalid_webhook_url':
      return apiError(400, 'invalid_request_error', 'invalid_webhook_url', r.message, r.param, headers);
    case 'invalid_events':
      return apiError(400, 'invalid_request_error', 'invalid_events', r.message, r.param, headers);
    case 'invalid_description':
      return apiError(400, 'invalid_request_error', 'invalid_description', r.message, r.param, headers);
    case 'invalid_status':
      return apiError(400, 'invalid_request_error', 'invalid_status', r.message, r.param, headers);
    case 'webhook_limit':
      return apiError(409, 'invalid_request_error', 'webhook_limit', r.message, r.param, headers);
    case 'webhooks_requires_upgrade':
      return apiError(402, 'permission_error', 'webhooks_requires_upgrade', r.message, r.param, headers);
  }
}
