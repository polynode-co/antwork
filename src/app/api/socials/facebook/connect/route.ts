import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyMcpConnectToken } from '@/lib/mcp-connect-token';
import { captureSocialConnectStarted } from '@/lib/social-connect-analytics';

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const mcpClaims = verifyMcpConnectToken(searchParams.get('mcpToken'));
  const workspaceId = mcpClaims ? mcpClaims.wid : searchParams.get('workspaceId');
  const userId = mcpClaims ? mcpClaims.uid : searchParams.get('userId');
  const onboarding = searchParams.get('onboarding') === 'true';
  // Reauth context — see linkedin/connect/route.ts for the rationale.
  const reauthenticate = searchParams.get('reauthenticate') === 'true';
  const reauthAccountId = reauthenticate ? searchParams.get('accountId') || null : null;

  if (!workspaceId || !userId) {
    return NextResponse.json(
      { error: 'Missing workspaceId or userId' },
      { status: 400 }
    );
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

  const clientId = process.env.FACEBOOK_CLIENT_ID;
    const redirectUri = `${process.env.APP_URL}/api/socials/facebook/callback`;
  
  if (!clientId) {
    return NextResponse.json(
      { error: 'Facebook client ID not configured' },
      { status: 500 }
    );
  }

  // Store state in query params for verification in callback
  const state = Buffer.from(JSON.stringify({
    workspaceId,
    userId,
    onboarding,
    reauthAccountId,
  })).toString('base64');
  
  // Facebook permissions for page management
  // pages_show_list: Required to retrieve pages via /me/accounts endpoint
  // pages_manage_posts: Required to post to pages
  // business_management: Required for pages under Business Manager (most business pages)
  //   - Without this, /me/accounts returns 0 pages even if selected during OAuth
  //   - This permission shows a "business selection" screen during OAuth
  //   - Unfortunately unavoidable for business-owned pages
  // pages_read_engagement: Required to read post reactions, comments, shares, and insights
  // read_insights: Required for post insights (impressions, engaged users)
  // All these permissions are available in Development mode for testing
  const scope = 'pages_show_list,pages_manage_posts,pages_read_engagement,business_management,read_insights';
  
  // Force user to enter email/login instead of auto-selecting logged-in account
  // auth_type=reauthenticate forces the login screen to appear
  const authUrl = `https://www.facebook.com/v22.0/dialog/oauth?` +
    `response_type=code&` +
    `client_id=${clientId}&` +
    `redirect_uri=${encodeURIComponent(redirectUri)}&` +
    `state=${state}&` +
    `scope=${encodeURIComponent(scope)}&` +
    `auth_type=reauthenticate`;

  // Intent, recorded before we hand off to facebook. Without this the
  // consent-screen drop-off is invisible: a user who never clicked and a
  // user who clicked and bailed both produce no event at all.
  await captureSocialConnectStarted({
    userId,
    workspaceId,
    platform: 'facebook',
    isReconnect: reauthenticate,
    surface: mcpClaims ? 'mcp' : 'web',
  });

  return NextResponse.redirect(authUrl);
}

