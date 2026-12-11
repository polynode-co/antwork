import { NextRequest, NextResponse } from 'next/server';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { EVENTS } from '@/lib/events';
import { getAdminAuth } from '@/lib/firebase-admin';
import { disconnectAllAiClients } from '@/lib/oauth-ai-connections';
import { captureServer } from '@/lib/server-analytics';

export const dynamic = 'force-dynamic';

/**
 * Sign out everywhere (Settings › Security): what someone does when they think
 * another person is in their account.
 *
 * Ends every AI connection (`disconnectAllAiClients`: each MCP OAuth access
 * and refresh token of this user), then revokes the Firebase refresh tokens,
 * so no browser can mint a new ID token and the sensitive routes refuse the
 * ones already issued (`checkRevoked`). This browser is signed out too; the
 * page does that once this answers.
 *
 * API keys are left alone: they run unattended integrations, and the
 * confirmation says so and links to where they are deleted.
 *
 * AI connections first: if the Firebase call fails the person still holds a
 * session to try again with, and a retry is harmless.
 */
export async function POST(request: NextRequest) {
  let userId: string | undefined;
  try {
    const auth = await verifyAuthOrRespond(request, { checkRevoked: true });
    if (auth instanceof NextResponse) return auth;
    userId = auth.userId;

    const aiConnections = await disconnectAllAiClients(userId);
    await getAdminAuth().revokeRefreshTokens(userId);

    await captureServer(userId, EVENTS.SIGNED_OUT_EVERYWHERE, { ai_connections: aiConnections });

    return NextResponse.json({ signedOut: true, aiConnections });
  } catch (error) {
    return serverErrorResponse(error, 'api.user.sign_out_everywhere', {
      distinctId: userId,
      body: { error: 'Could not sign out everywhere' },
    });
  }
}
