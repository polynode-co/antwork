import { NextRequest, NextResponse } from 'next/server';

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

  const clientId = process.env.LINKEDIN_CLIENT_ID;
  const redirectUri = `${process.env.NEXT_PUBLIC_APP_URL}/api/socials/linkedin/callback`;
  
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
  const scope = 'r_basicprofile w_member_social r_member_postAnalytics r_member_profileAnalytics r_1st_connections_size w_member_social_feed r_organization_social rw_organization_admin r_organization_followers r_organization_social_feed w_organization_social w_organization_social_feed';
  
  // Force user to enter email/login instead of auto-selecting logged-in account
  // LinkedIn doesn't have a standard parameter, but prompt=login may work
  // Note: LinkedIn may not support this parameter, but including it for consistency
  const authUrl = `https://www.linkedin.com/oauth/v2/authorization?` +
    `response_type=code&` +
    `client_id=${clientId}&` +
    `redirect_uri=${encodeURIComponent(redirectUri)}&` +
    `state=${state}&` +
    `scope=${encodeURIComponent(scope)}&` +
    `prompt=login`;

  return NextResponse.redirect(authUrl);
}

