import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyIdToken, getAdminDb } from '@/lib/firebase-admin';
import { verifyMcpConnectToken } from '@/lib/mcp-connect-token';
import { captureSocialConnectStarted } from '@/lib/social-connect-analytics';

export const dynamic = 'force-dynamic';

/**
 * Threads OAuth initiation endpoint
 * Redirects users to Threads authorization page
 */
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const token = searchParams.get('token');
    const mcpClaims = verifyMcpConnectToken(searchParams.get('mcpToken'));

    // MCP-initiated flow: trust the verified HMAC claims and skip the
    // Firebase ID-token check (the MCP server is the auth authority here).
    // Web flow: keep the existing Firebase ID-token requirement intact.
    const workspaceId = mcpClaims ? mcpClaims.wid : searchParams.get('workspaceId');
    const userId = mcpClaims ? mcpClaims.uid : searchParams.get('userId');
    const onboarding = searchParams.get('onboarding') === 'true';
    const reauthenticate = searchParams.get('reauthenticate') === 'true';
    const reauthAccountId = reauthenticate ? searchParams.get('accountId') || null : null;

    if (!workspaceId || !userId) {
      return NextResponse.json(
        { error: 'Missing required parameters: workspaceId and userId are required' },
        { status: 400 }
      );
    }

    if (!mcpClaims) {
      if (!token) {
        return NextResponse.json(
          { error: 'Missing required parameter: token' },
          { status: 400 }
        );
      }
      const decodedToken = await verifyIdToken(token);
      if (decodedToken.uid !== userId) {
        return NextResponse.json(
          { error: 'User ID mismatch' },
          { status: 401 }
        );
      }
    }

    // Check account limit during onboarding (5 accounts max)
    if (onboarding) {
      try {
        const adminDb = getAdminDb();
        const activeAccountsSnapshot = await adminDb
          .collection('social_accounts')
          .where('workspaceId', '==', workspaceId)
          .where('ownerId', '==', userId)
          .where('isActive', '==', true)
          .get();

        if (activeAccountsSnapshot.size >= 5) {
          const redirectUrl = `${process.env.APP_URL}/home?error=account_limit_reached`;
          return NextResponse.redirect(redirectUrl);
        }
      } catch (error) {
        // error-reporting: log-only — an advisory pre-check that fails open; the
        // limit is enforced again at the point of connection
        console.error('Error checking account limit:', error);
        // Continue with OAuth flow if check fails (fail open)
      }
    }

    const threadsClientId = process.env.THREADS_CLIENT_ID;
    const redirectUri = `${process.env.APP_URL}/api/socials/threads/callback`;
    
    if (!threadsClientId) {
      return NextResponse.json(
        { error: 'Threads client ID not configured' },
        { status: 500 }
      );
    }

    // Threads OAuth scopes
    const scopes = [
      'threads_basic',
      'threads_content_publish',
      'threads_manage_insights'
    ].join(',');

    const state = Buffer.from(JSON.stringify({
      userId: userId,
      workspaceId: workspaceId,
      timestamp: Date.now(),
      onboarding,
      reauthAccountId,
    })).toString('base64');

    const authUrl = new URL('https://www.threads.net/oauth/authorize');
    authUrl.searchParams.set('client_id', threadsClientId);
    authUrl.searchParams.set('redirect_uri', redirectUri);
    authUrl.searchParams.set('scope', scopes);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('state', state);
    // Force user to enter email/login instead of auto-selecting logged-in account
    // auth_type=reauthenticate forces the login screen to appear
    authUrl.searchParams.set('auth_type', 'reauthenticate');

    // Intent, recorded before we hand off to threads. Without this the
    // consent-screen drop-off is invisible: a user who never clicked and a
    // user who clicked and bailed both produce no event at all.
    await captureSocialConnectStarted({
      userId,
      workspaceId,
      platform: 'threads',
      isReconnect: reauthenticate,
      surface: mcpClaims ? 'mcp' : 'web',
    });

    return NextResponse.redirect(authUrl.toString());

  } catch (error) {
    return serverErrorResponse(error, 'api.socials.threads.connect', {
      body: { error: 'Failed to initiate Threads authentication' },
    });
  }
}

