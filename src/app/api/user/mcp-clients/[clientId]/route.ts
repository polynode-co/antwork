import { NextRequest, NextResponse } from 'next/server';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { EVENTS } from '@/lib/events';
import { disconnectAiClient, isClientIdShape } from '@/lib/oauth-ai-connections';
import { captureServer } from '@/lib/server-analytics';

export const dynamic = 'force-dynamic';

/**
 * Disconnect one AI client from Settings → Connected apps: the same end as the
 * client's own /oauth/revoke, for every token of the signed-in user's grant
 * (`disconnectAiClient`). A client the user holds no live grant for answers
 * 404, whether it belongs to someone else or does not exist, so the answer
 * confirms nothing about anyone else's connections.
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ clientId: string }> },
) {
  try {
    const auth = await verifyAuthOrRespond(request, { checkRevoked: true });
    if (auth instanceof NextResponse) return auth;

    const { clientId } = await params;
    if (!isClientIdShape(clientId) || !(await disconnectAiClient(auth.userId, clientId))) {
      return NextResponse.json({ error: 'Connection not found' }, { status: 404 });
    }

    await captureServer(auth.userId, EVENTS.AI_CLIENT_DISCONNECTED, { client_id: clientId, via: 'settings' });

    return NextResponse.json({ clientId, revoked: true });
  } catch (error) {
    return serverErrorResponse(error, 'api.user.mcp_clients.revoke', {
      body: { error: 'Failed to disconnect the AI client' },
    });
  }
}
