import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { adminDb } from '@/lib/firebase-admin';
import { verifyAuthOrRespond } from '@/lib/api-auth';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }

    const { userId } = authResult;

    // Two queries in parallel:
    //   1. oauth_clients ever associated with this user
    //   2. all refresh tokens for this user (we filter live ones in memory)
    //
    // Step 2 is the disconnect-detection backstop: RFC 7009 /revoke clears
    // last_active_user_id directly (see agent-service oauth/storage.py), but
    // some MCP clients just delete local config without calling /revoke.
    // Their refresh token then either gets marked revoked elsewhere or expires
    // and falls off — either way we don't include them in the result.
    const [clientsSnap, tokensSnap] = await Promise.all([
      adminDb
        .collection('oauth_clients')
        .where('last_active_user_id', '==', userId)
        .get(),
      adminDb
        .collection('oauth_refresh_tokens')
        .where('user_id', '==', userId)
        .get(),
    ]);

    // "Live" refresh token = no revoked_at AND expires_at > now.
    // Note: the agent's 30s rotation grace period is for concurrent refresh
    // requests, not "still connected" — once revoked_at is set we treat the
    // client as disconnected immediately for gating purposes.
    const nowMs = Date.now();
    const liveClientIds = new Set<string>();
    for (const doc of tokensSnap.docs) {
      const data = doc.data();
      if (data.revoked_at) continue;
      const expiresAt = data.expires_at ? new Date(data.expires_at).getTime() : 0;
      if (expiresAt <= nowMs) continue;
      if (data.client_id) liveClientIds.add(data.client_id);
    }

    const clients = clientsSnap.docs
      .filter((doc) => liveClientIds.has(doc.id))
      .map((doc) => {
        const data = doc.data();
        return {
          clientId: doc.id,
          clientName: data.client_name || 'Unknown Client',
          createdAt: data.created_at?.toDate?.()?.toISOString() || null,
          lastActiveAt: data.last_active_at?.toDate?.()?.toISOString() || null,
          // The app the agent saw on this client's requests (claude_code,
          // claude_web, chatgpt…). Tells Claude Code apart from claude.ai,
          // which share the registration name "Claude". See `resolveMcpClient`.
          surface: typeof data.last_client_surface === 'string' ? data.last_client_surface : null,
        };
      });

    // Sort by last active (most recent first)
    clients.sort((a, b) => {
      if (!a.lastActiveAt) return 1;
      if (!b.lastActiveAt) return -1;
      return new Date(b.lastActiveAt).getTime() - new Date(a.lastActiveAt).getTime();
    });

    return NextResponse.json({ clients });
  } catch (error) {
    return serverErrorResponse(error, 'api.user.mcp_clients', {
      body: { error: 'Failed to fetch connected AI agents' },
    });
  }
}
