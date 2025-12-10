import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const workspaceId = searchParams.get('workspaceId');
  const userId = searchParams.get('userId');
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
        const redirectUrl = `${process.env.APP_URL}/onboarding?error=account_limit_reached`;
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
  
  // LinkedIn API v2 scopes
  // Required scopes:
  // - r_basicprofile: Get user profile information
  // - w_member_social: Create posts and upload media for personal accounts
  // - rw_organization_admin: Required to access organizationAcls endpoint (list organization pages user manages)
  // - w_organization_social: Create posts and upload media for organization accounts
  // Note: r_organization_social is NOT needed - rw_organization_admin is sufficient for listing organizations
  // Note: w_member_social_feed and w_organization_social_feed are NOT needed - they're only for
  // creating comments/reactions on existing posts, not for creating new posts
  const scope = 'r_basicprofile w_member_social rw_organization_admin w_organization_social';
  
  const authUrl = `https://www.linkedin.com/oauth/v2/authorization?` +
    `response_type=code&` +
    `client_id=${clientId}&` +
    `redirect_uri=${encodeURIComponent(redirectUri)}&` +
    `state=${encodeURIComponent(state)}&` +
    `scope=${encodeURIComponent(scope)}`;

  return NextResponse.redirect(authUrl);
}

