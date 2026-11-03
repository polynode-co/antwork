import { NextRequest, NextResponse } from 'next/server';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { withApiRequestAnalytics } from '@/lib/api-v1/request-analytics';
import { webhookRefusal } from '@/lib/api-v1/webhooks';
import { deleteWebhook, getWebhook, updateWebhook } from '@/lib/webhooks/endpoints';

/**
 * `GET`, `PATCH` and `DELETE /api/v1/webhooks/{id}`. PATCH takes any of
 * `url`, `events`, `description`, `status` (`active` | `disabled`); turning
 * an endpoint switched off after repeated failures back on resets its count.
 */
type Ctx = { params: Promise<{ webhookId: string }> };

async function handleGet(request: NextRequest, { params }: Ctx) {
  let ownerId: string | undefined;
  try {
    const auth = await authenticateApiV1(request, { scope: 'read' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);
    const result = await getWebhook(ownerId, (await params).webhookId);
    if (!result.ok) return webhookRefusal(result, headers);
    return NextResponse.json(result.webhook, { headers });
  } catch (error) {
    return apiServerError(error, 'api.v1.webhooks.get', ownerId);
  }
}

async function handlePatch(request: NextRequest, { params }: Ctx) {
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
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length === 0) {
      return apiError(400, 'invalid_request_error', 'invalid_body', 'Body must be a JSON object with any of `url`, `events`, `description`, `status`.', undefined, headers);
    }
    const result = await updateWebhook(ownerId, (await params).webhookId, body);
    if (!result.ok) return webhookRefusal(result, headers);
    return NextResponse.json(result.webhook, { headers });
  } catch (error) {
    return apiServerError(error, 'api.v1.webhooks.update', ownerId);
  }
}

async function handleDelete(request: NextRequest, { params }: Ctx) {
  let ownerId: string | undefined;
  try {
    const auth = await authenticateApiV1(request, { scope: 'write' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);
    const { webhookId } = await params;
    const result = await deleteWebhook(ownerId, webhookId);
    if (!result.ok) return webhookRefusal(result, headers);
    return NextResponse.json({ object: 'webhook_deleted', id: webhookId, deleted: true }, { headers });
  } catch (error) {
    return apiServerError(error, 'api.v1.webhooks.delete', ownerId);
  }
}

export const GET = withApiRequestAnalytics('GET /v1/webhooks/{webhookId}', handleGet);
export const PATCH = withApiRequestAnalytics('PATCH /v1/webhooks/{webhookId}', handlePatch);
export const DELETE = withApiRequestAnalytics('DELETE /v1/webhooks/{webhookId}', handleDelete);
