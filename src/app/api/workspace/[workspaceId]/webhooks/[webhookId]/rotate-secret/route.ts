import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { rotateWebhookSecret } from '@/lib/webhooks/endpoints';
import { webhookAppRefusal } from '@/lib/webhooks/http';

export const dynamic = 'force-dynamic';

/** POST …/rotate-secret: a new signing secret, shown once. Same engine as `/api/v1/webhooks`. */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string; webhookId: string }> }) {
  let userId: string | undefined;
  const { workspaceId, webhookId } = await props.params;
  try {
    const auth = await verifyAuthOrRespond(request);
    if (auth instanceof NextResponse) return auth;
    userId = auth.userId;
    const result = await rotateWebhookSecret(userId, webhookId);
    if (!result.ok) return webhookAppRefusal(result);
    return NextResponse.json({ webhook: result.webhook, secret: result.secret });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.webhooks.rotate_secret', { body: { error: 'Failed to rotate the secret.' }, distinctId: userId, workspaceId });
  }
}
