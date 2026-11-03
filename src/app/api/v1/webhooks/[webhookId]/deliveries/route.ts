import { NextRequest, NextResponse } from 'next/server';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { apiServerError } from '@/lib/api-v1/errors';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { withApiRequestAnalytics } from '@/lib/api-v1/request-analytics';
import { webhookRefusal } from '@/lib/api-v1/webhooks';
import { listWebhookDeliveries } from '@/lib/webhooks/endpoints';

/**
 * `GET /api/v1/webhooks/{id}/deliveries` — the last 50 delivery attempts,
 * newest first, kept 30 days. One row per attempt, so a retried event shows
 * each try; `final` marks the one that ended it.
 */
async function handleGet(request: NextRequest, { params }: { params: Promise<{ webhookId: string }> }) {
  let ownerId: string | undefined;
  try {
    const auth = await authenticateApiV1(request, { scope: 'read' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);
    const result = await listWebhookDeliveries(ownerId, (await params).webhookId);
    if (!result.ok) return webhookRefusal(result, headers);
    return NextResponse.json({ object: 'list', deliveries: result.deliveries }, { headers });
  } catch (error) {
    return apiServerError(error, 'api.v1.webhooks.deliveries', ownerId);
  }
}

export const GET = withApiRequestAnalytics('GET /v1/webhooks/{webhookId}/deliveries', handleGet);
