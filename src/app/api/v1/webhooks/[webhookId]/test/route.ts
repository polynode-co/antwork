import { NextRequest, NextResponse } from 'next/server';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { apiServerError } from '@/lib/api-v1/errors';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { withApiRequestAnalytics } from '@/lib/api-v1/request-analytics';
import { webhookRefusal } from '@/lib/api-v1/webhooks';
import { sendTestWebhook } from '@/lib/webhooks/endpoints';

/**
 * `POST /api/v1/webhooks/{id}/test` — queue a signed `ping` event, even to a
 * disabled endpoint. 202: it is delivered like any other event, and its
 * outcome appears in `GET …/deliveries` a few seconds later.
 */
async function handlePost(request: NextRequest, { params }: { params: Promise<{ webhookId: string }> }) {
  let ownerId: string | undefined;
  try {
    const auth = await authenticateApiV1(request, { scope: 'write' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);
    const result = await sendTestWebhook(ownerId, (await params).webhookId);
    if (!result.ok) return webhookRefusal(result, headers);
    return NextResponse.json({ object: 'webhook_test', eventId: result.eventId, queued: true }, { status: 202, headers });
  } catch (error) {
    return apiServerError(error, 'api.v1.webhooks.test', ownerId);
  }
}

export const POST = withApiRequestAnalytics('POST /v1/webhooks/{webhookId}/test', handlePost);
