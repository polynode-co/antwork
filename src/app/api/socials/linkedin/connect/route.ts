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
  // Available scopes:
  // - openid: Basic authentication
  // - profile: User profile information
  // - email: User email address
  // - w_member_social: Post to personal LinkedIn profile
  // 
  // Note: r_organization_social is not requested here
  // Organization account sync will be skipped gracefully in the callback
  const scope = 'openid profile email w_member_social';
  
  const authUrl = `https://www.linkedin.com/oauth/v2/authorization?` +
    `response_type=code&` +
    `client_id=${clientId}&` +
    `redirect_uri=${encodeURIComponent(redirectUri)}&` +
    `state=${state}&` +
    `scope=${encodeURIComponent(scope)}`;

  return NextResponse.redirect(authUrl);
}

