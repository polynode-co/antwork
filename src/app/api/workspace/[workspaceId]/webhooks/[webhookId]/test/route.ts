import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { sendTestWebhook } from '@/lib/webhooks/endpoints';
import { webhookAppRefusal } from '@/lib/webhooks/http';

export const dynamic = 'force-dynamic';

/** POST …/test: queue a signed `ping`; its outcome shows in the deliveries. Same engine as `/api/v1/webhooks`. */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string; webhookId: string }> }) {
  let userId: string | undefined;
  const { workspaceId, webhookId } = await props.params;
  try {
    const auth = await verifyAuthOrRespond(request);
    if (auth instanceof NextResponse) return auth;
    userId = auth.userId;
    const result = await sendTestWebhook(userId, webhookId);
    if (!result.ok) return webhookAppRefusal(result);
    return NextResponse.json({ eventId: result.eventId });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.webhooks.test', { body: { error: 'Failed to send a test event.' }, distinctId: userId, workspaceId });
  }
}
