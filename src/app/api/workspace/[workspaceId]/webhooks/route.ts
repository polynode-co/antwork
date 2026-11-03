import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { createWebhook, listWebhooks } from '@/lib/webhooks/endpoints';
import { webhookAppRefusal } from '@/lib/webhooks/http';

export const dynamic = 'force-dynamic';

/**
 * GET / POST /api/workspace/[workspaceId]/webhooks: the Developer page's
 * list and create. Same engine as `/api/v1/webhooks`. POST answers the
 * signing `secret` once.
 */
export async function GET(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  let userId: string | undefined;
  const { workspaceId } = await props.params;
  try {
    const auth = await verifyAuthOrRespond(request);
    if (auth instanceof NextResponse) return auth;
    userId = auth.userId;
    const result = await listWebhooks(userId, workspaceId);
    if (!result.ok) return webhookAppRefusal(result);
    return NextResponse.json({ webhooks: result.webhooks });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.webhooks.list', { body: { error: 'Failed to load webhooks.' }, distinctId: userId, workspaceId });
  }
}

export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  let userId: string | undefined;
  const { workspaceId } = await props.params;
  try {
    const auth = await verifyAuthOrRespond(request);
    if (auth instanceof NextResponse) return auth;
    userId = auth.userId;
    const body = (await request
      .json()
      // error-reporting: log-only — a malformed body is answered with the 400 below.
      .catch(() => ({}))) as Record<string, unknown>;
    const result = await createWebhook(userId, workspaceId, body ?? {}, 'web');
    if (!result.ok) return webhookAppRefusal(result);
    return NextResponse.json({ webhook: result.webhook, secret: result.secret }, { status: 201 });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.webhooks.create', { body: { error: 'Failed to create the webhook.' }, distinctId: userId, workspaceId });
  }
}
