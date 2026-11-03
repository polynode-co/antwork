import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { listWebhookDeliveries } from '@/lib/webhooks/endpoints';
import { webhookAppRefusal } from '@/lib/webhooks/http';

export const dynamic = 'force-dynamic';

/** GET …/deliveries: the last 50 attempts, newest first. Same engine as `/api/v1/webhooks`. */
export async function GET(request: NextRequest, props: { params: Promise<{ workspaceId: string; webhookId: string }> }) {
  let userId: string | undefined;
  const { workspaceId, webhookId } = await props.params;
  try {
    const auth = await verifyAuthOrRespond(request);
    if (auth instanceof NextResponse) return auth;
    userId = auth.userId;
    const result = await listWebhookDeliveries(userId, webhookId);
    if (!result.ok) return webhookAppRefusal(result);
    return NextResponse.json({ deliveries: result.deliveries });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.webhooks.deliveries', { body: { error: 'Failed to load deliveries.' }, distinctId: userId, workspaceId });
  }
}
