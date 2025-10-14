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

  const clientId = process.env.FACEBOOK_CLIENT_ID;
    const redirectUri = `${process.env.NEXT_PUBLIC_APP_URL}/api/socials/facebook/callback`;
  
  if (!clientId) {
    return NextResponse.json(
      { error: 'Facebook client ID not configured' },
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
  
  // Facebook permissions - must match what's configured in Meta App Dashboard
  // All these permissions are available in Development mode for testing
  const scope = 'email,public_profile,pages_manage_posts,pages_read_engagement,pages_manage_metadata,business_management';
  
  const authUrl = `https://www.facebook.com/v18.0/dialog/oauth?` +
    `response_type=code&` +
    `client_id=${clientId}&` +
    `redirect_uri=${encodeURIComponent(redirectUri)}&` +
    `state=${state}&` +
    `scope=${encodeURIComponent(scope)}`;

  return NextResponse.redirect(authUrl);
}
