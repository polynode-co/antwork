import { NextRequest, NextResponse } from 'next/server';

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const projectId = searchParams.get('projectId');
  const userId = searchParams.get('userId');
  const teamId = searchParams.get('teamId');
  const campaignId = searchParams.get('campaignId');

  if (!projectId || !userId) {
    return NextResponse.json(
      { error: 'Missing projectId or userId' },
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
    projectId, 
    userId, 
    teamId: teamId || null,
    campaignId: campaignId || null
  })).toString('base64');
  
  // LinkedIn API v2 scopes - added r_organization_social for company page access
  const scope = 'openid profile email w_member_social r_organization_social';
  
  const authUrl = `https://www.linkedin.com/oauth/v2/authorization?` +
    `response_type=code&` +
    `client_id=${clientId}&` +
    `redirect_uri=${encodeURIComponent(redirectUri)}&` +
    `state=${state}&` +
    `scope=${encodeURIComponent(scope)}`;

  return NextResponse.redirect(authUrl);
}
