import { NextRequest, NextResponse } from 'next/server';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { resolveWorkspace } from '@/lib/api-v1/workspace';
import { withApiRequestAnalytics } from '@/lib/api-v1/request-analytics';
import { webhookRefusal } from '@/lib/api-v1/webhooks';
import { createWebhook, listWebhooks } from '@/lib/webhooks/endpoints';

/**
 * `GET /api/v1/webhooks` and `POST /api/v1/webhooks` — a workspace's webhook
 * endpoints, and registering one.
 *
 * The create answers with `secret` (`whsec_…`) once; it signs every delivery
 * (Standard Webhooks headers) and is never shown again, except by rotating
 * it. The POST/DELETE pair is what a REST-hook trigger (Zapier, n8n) calls to
 * subscribe and unsubscribe. Engine: `src/lib/webhooks/endpoints.ts`, shared
 * with the web app's Developer page.
 */
async function handleGet(request: NextRequest) {
  let ownerId: string | undefined;
  try {
    const auth = await authenticateApiV1(request, { scope: 'read' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);

    const ws = await resolveWorkspace(ownerId, new URL(request.url).searchParams.get('workspaceId'));
    if (!ws.ok) return apiError(ws.code === 'workspace_not_found' ? 404 : 400, 'invalid_request_error', ws.code, ws.message, 'workspaceId', headers);

    const result = await listWebhooks(ownerId, ws.workspaceId);
    if (!result.ok) return webhookRefusal(result, headers);
    return NextResponse.json({ object: 'list', webhooks: result.webhooks }, { headers });
  } catch (error) {
    return apiServerError(error, 'api.v1.webhooks.list', ownerId);
  }
}

async function handlePost(request: NextRequest) {
  let ownerId: string | undefined;
  try {
    const auth = await authenticateApiV1(request, { scope: 'write' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);

    const body = (await request
      .json()
      // error-reporting: log-only — an unparsable body is the caller's, answered below.
      .catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return apiError(400, 'invalid_request_error', 'invalid_body', 'Body must be a JSON object.', undefined, headers);
    }

    const ws = await resolveWorkspace(ownerId, body.workspaceId);
    if (!ws.ok) return apiError(ws.code === 'workspace_not_found' ? 404 : 400, 'invalid_request_error', ws.code, ws.message, 'workspaceId', headers);

    const result = await createWebhook(ownerId, ws.workspaceId, body, 'api');
    if (!result.ok) return webhookRefusal(result, headers);
    return NextResponse.json({ ...result.webhook, secret: result.secret }, { status: 201, headers });
  } catch (error) {
    return apiServerError(error, 'api.v1.webhooks.create', ownerId);
  }
}

export const GET = withApiRequestAnalytics('GET /v1/webhooks', handleGet);
export const POST = withApiRequestAnalytics('POST /v1/webhooks', handlePost);
