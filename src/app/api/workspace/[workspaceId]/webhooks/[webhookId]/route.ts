import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { deleteWebhook, updateWebhook } from '@/lib/webhooks/endpoints';
import { webhookAppRefusal } from '@/lib/webhooks/http';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ workspaceId: string; webhookId: string }> };

/** PATCH /api/workspace/[workspaceId]/webhooks/[webhookId]: `url`, `events`, `description`, `status`. */
export async function PATCH(request: NextRequest, props: Ctx) {
  let userId: string | undefined;
  const { workspaceId, webhookId } = await props.params;
  try {
    const auth = await verifyAuthOrRespond(request);
    if (auth instanceof NextResponse) return auth;
    userId = auth.userId;
    const body = (await request
      .json()
      // error-reporting: log-only — a malformed body changes nothing; the engine refuses bad fields.
      .catch(() => ({}))) as Record<string, unknown>;
    const result = await updateWebhook(userId, webhookId, body ?? {});
    if (!result.ok) return webhookAppRefusal(result);
    return NextResponse.json({ webhook: result.webhook });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.webhooks.update', { body: { error: 'Failed to update the webhook.' }, distinctId: userId, workspaceId });
  }
}

/** DELETE /api/workspace/[workspaceId]/webhooks/[webhookId]. */
export async function DELETE(request: NextRequest, props: Ctx) {
  let userId: string | undefined;
  const { workspaceId, webhookId } = await props.params;
  try {
    const auth = await verifyAuthOrRespond(request);
    if (auth instanceof NextResponse) return auth;
    userId = auth.userId;
    const result = await deleteWebhook(userId, webhookId);
    if (!result.ok) return webhookAppRefusal(result);
    return NextResponse.json({ deleted: true });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.webhooks.delete', { body: { error: 'Failed to delete the webhook.' }, distinctId: userId, workspaceId });
  }
}
