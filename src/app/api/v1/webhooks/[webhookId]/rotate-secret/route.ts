import { NextRequest, NextResponse } from 'next/server';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { apiServerError } from '@/lib/api-v1/errors';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { withApiRequestAnalytics } from '@/lib/api-v1/request-analytics';
import { webhookRefusal } from '@/lib/api-v1/webhooks';
import { rotateWebhookSecret } from '@/lib/webhooks/endpoints';

/**
 * `POST /api/v1/webhooks/{id}/rotate-secret` — a new signing secret, shown
 * once. The old one stops signing immediately, so update the receiver first
 * to accept both, or expect deliveries to fail verification until it is.
 */
async function handlePost(request: NextRequest, { params }: { params: Promise<{ webhookId: string }> }) {
  let ownerId: string | undefined;
  try {
    const auth = await authenticateApiV1(request, { scope: 'write' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);
    const result = await rotateWebhookSecret(ownerId, (await params).webhookId);
    if (!result.ok) return webhookRefusal(result, headers);
    return NextResponse.json({ ...result.webhook, secret: result.secret }, { headers });
  } catch (error) {
    return apiServerError(error, 'api.v1.webhooks.rotate_secret', ownerId);
  }
}

export const POST = withApiRequestAnalytics('POST /v1/webhooks/{webhookId}/rotate-secret', handlePost);
