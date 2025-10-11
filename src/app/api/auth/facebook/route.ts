import { NextRequest, NextResponse } from 'next/server';

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const projectId = searchParams.get('projectId');
  const userId = searchParams.get('userId');

  if (!projectId || !userId) {
    return NextResponse.json(
      { error: 'Missing projectId or userId' },
      { status: 400 }
    );
  }

  const clientId = process.env.FACEBOOK_CLIENT_ID;
  const redirectUri = `${process.env.NEXT_PUBLIC_APP_URL}/api/auth/facebook/callback`;
  
  if (!clientId) {
    return NextResponse.json(
      { error: 'Facebook client ID not configured' },
      { status: 500 }
    );
  }

  // Store state in query params for verification in callback
  const state = Buffer.from(JSON.stringify({ projectId, userId })).toString('base64');
  
  // Facebook API scopes for posting and reading user data
  const scope = 'pages_manage_posts,pages_read_engagement,pages_show_list,public_profile,email';
  
  const authUrl = `https://www.facebook.com/v18.0/dialog/oauth?` +
    `response_type=code&` +
    `client_id=${clientId}&` +
    `redirect_uri=${encodeURIComponent(redirectUri)}&` +
    `state=${state}&` +
    `scope=${encodeURIComponent(scope)}`;

  return NextResponse.redirect(authUrl);
}
