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

  const clientId = process.env.FACEBOOK_CLIENT_ID;
  const redirectUri = `${process.env.NEXT_PUBLIC_APP_URL}/api/socials/instagram/callback`;
  
  if (!clientId) {
    return NextResponse.json(
      { error: 'Facebook client ID not configured (Instagram uses Facebook OAuth)' },
      { status: 500 }
    );
  }

  // Store state in query params for verification in callback
  const state = Buffer.from(JSON.stringify({ 
    workspaceId, 
    userId,
    onboarding
  })).toString('base64');
  
  // Facebook permissions for Instagram - request Instagram permissions
  // Note: Instagram accounts must be Business accounts linked to Facebook Pages
  const scope = 'pages_show_list,instagram_basic,instagram_content_publish,pages_read_engagement';
  
  const authUrl = `https://www.facebook.com/v18.0/dialog/oauth?` +
    `response_type=code&` +
    `client_id=${clientId}&` +
    `redirect_uri=${encodeURIComponent(redirectUri)}&` +
    `state=${state}&` +
    `scope=${encodeURIComponent(scope)}`;

  return NextResponse.redirect(authUrl);
}

