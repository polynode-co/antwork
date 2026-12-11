import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { adminDb } from '@/lib/firebase-admin';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { isLiveToken, timestampMillis } from '@/lib/oauth-ai-connections';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const authResult = await verifyAuthOrRespond(request, { checkRevoked: true });
    if (authResult instanceof NextResponse) {
      return authResult;
    }

    const { userId } = authResult;

    // Who is connected is the user's live refresh tokens: the grant the agent
    // writes when OAuth completes (`user_id` + `client_id`), the same moment
    // it records `ai_client_connected`.
    //
    // It used to be `oauth_clients where last_active_user_id == user`, which
    // the agent only stamps on the client's first MCP request. ChatGPT makes
    // none until the connector is used in a chat, so a user who had just
    // connected it was not in this list: the install panel never said
    // "connected" and reported `ai_connect_stalled` three minutes later for a
    // ChatGPT handoff that had worked (#3025).
    //
    // A token is what a disconnect removes too: RFC 7009 /revoke marks it
    // revoked (agent-service oauth/storage.py), and a client that just
    // deletes its local config stops rotating it, so it expires.
    const tokensSnap = await adminDb
      .collection('oauth_refresh_tokens')
      .where('user_id', '==', userId)
      .get();

    // "Live" refresh token = no revoked_at AND expires_at > now.
    // Note: the agent's 30s rotation grace period is for concurrent refresh
    // requests, not "still connected" — once revoked_at is set we treat the
    // client as disconnected immediately for gating purposes.
    // The agent stores a Firestore Timestamp: `timestampMillis` reads it, where
    // `new Date(timestamp)` was an invalid date that compared as "not expired".
    const nowMs = Date.now();
    const liveClientIds = new Set<string>();
    for (const doc of tokensSnap.docs) {
      const data = doc.data();
      if (!isLiveToken(data, nowMs)) continue;
      if (typeof data.client_id === 'string' && data.client_id) liveClientIds.add(data.client_id);
    }
    // When this user connected each live client: its oldest unexpired token,
    // because rotation keeps the earlier ones until they expire. The client's
    // own `created_at` is when it registered, which a client shared by many
    // users did long before this one signed in.
    const connectedAt = new Map<string, number>();
    for (const doc of tokensSnap.docs) {
      const data = doc.data();
      const clientId = data.client_id;
      if (typeof clientId !== 'string' || !liveClientIds.has(clientId)) continue;
      if (!(timestampMillis(data.expires_at) > nowMs)) continue;
      const created = timestampMillis(data.created_at);
      if (created && created < (connectedAt.get(clientId) ?? Infinity)) connectedAt.set(clientId, created);
    }

    const clientDocs =
      liveClientIds.size > 0
        ? await adminDb.getAll(...[...liveClientIds].map((id) => adminDb.collection('oauth_clients').doc(id)))
        : [];

    const clients = clientDocs
      .filter((doc) => doc.exists)
      .map((doc) => {
        const data = doc.data() ?? {};
        // `last_active_*` describe the client's latest request, whoever made
        // it. Only this user's own activity is theirs to see.
        const own = data.last_active_user_id === userId;
        return {
          clientId: doc.id,
          clientName: data.client_name || 'Unknown Client',
          createdAt: data.created_at?.toDate?.()?.toISOString() || null,
          connectedAt: connectedAt.has(doc.id) ? new Date(connectedAt.get(doc.id)!).toISOString() : null,
          lastActiveAt: own ? data.last_active_at?.toDate?.()?.toISOString() || null : null,
          // The app the agent saw on this client's requests (claude_code,
          // claude_web, chatgpt…). Tells Claude Code apart from claude.ai,
          // which share the registration name "Claude". See `resolveMcpClient`.
          surface: own && typeof data.last_client_surface === 'string' ? data.last_client_surface : null,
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
