import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyMcpConnectToken } from '@/lib/mcp-connect-token';

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const mcpClaims = verifyMcpConnectToken(searchParams.get('mcpToken'));
  const workspaceId = mcpClaims ? mcpClaims.wid : searchParams.get('workspaceId');
  const userId = mcpClaims ? mcpClaims.uid : searchParams.get('userId');
  const onboarding = searchParams.get('onboarding') === 'true';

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
      console.error('Error checking account limit:', error);
      // Continue with OAuth flow if check fails (fail open)
    }
  }

  const clientId = process.env.LINKEDIN_CLIENT_ID;
  const redirectUri = `${process.env.APP_URL}/api/socials/linkedin/callback`;
  
  if (!clientId) {
    return NextResponse.json(
      { error: 'LinkedIn client ID not configured' },
      { status: 500 }
    );
  }

  // Store state in query params for verification in callback
  const state = Buffer.from(JSON.stringify({ 
    workspaceId, 
    userId,
    onboarding
  })).toString('base64');
  
  // LinkedIn OAuth scopes - only request what we actually use
  const scope = [
    'r_basicprofile',          // Profile info (/v2/me)
    'w_member_social',         // Publish personal posts (/v2/ugcPosts, /rest/posts)
    'r_member_postAnalytics',  // Personal post metrics (/v2/shareStatistics)
    'rw_organization_admin',   // List org pages (/v2/organizationAcls)
    'w_organization_social',   // Publish org posts (/v2/ugcPosts)
    'r_organization_social',   // Org post metrics (/v2/organizationalEntityShareStatistics)
  ].join(' ');
  
  const authUrl = `https://www.linkedin.com/oauth/v2/authorization?` +
    `response_type=code&` +
    `client_id=${clientId}&` +
    `redirect_uri=${encodeURIComponent(redirectUri)}&` +
    `state=${encodeURIComponent(state)}&` +
    `scope=${encodeURIComponent(scope)}`;

  return NextResponse.redirect(authUrl);
}

