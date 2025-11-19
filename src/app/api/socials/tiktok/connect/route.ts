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

  const clientId = process.env.TIKTOK_CLIENT_ID;
  const redirectUri = `${process.env.NEXT_PUBLIC_APP_URL}/api/socials/tiktok/callback`;

  if (!clientId || !redirectUri) {
    const redirectUrl = workspaceId
      ? `${process.env.NEXT_PUBLIC_APP_URL}/workspace/${workspaceId}/socials?error=tiktok_config_missing`
      : `${process.env.NEXT_PUBLIC_APP_URL}/home?error=tiktok_config_missing`;
    return NextResponse.redirect(redirectUrl);
  }

  // Store state in query params for verification in callback
  const state = Buffer.from(JSON.stringify({
    workspaceId,
    userId,
    onboarding,
  })).toString('base64url');

  // TikTok OAuth 2.0 scopes
  // video.publish - Directly post content to a user's TikTok profile (required for publishing)
  // video.upload - Upload videos as drafts (optional, for draft functionality)
  // user.info.basic - Get basic user information
  const scope = 'user.info.basic,video.publish,video.upload';

  // TikTok OAuth 2.0 authorization URL
  // Docs: https://developers.tiktok.com/doc/content-posting-api-get-started/
  const authUrl = `https://www.tiktok.com/v2/auth/authorize/` +
    `?client_key=${encodeURIComponent(clientId)}` +
    `&redirect_uri=${encodeURIComponent(redirectUri)}` +
    `&response_type=code` +
    `&scope=${encodeURIComponent(scope)}` +
    `&state=${encodeURIComponent(state)}`;

  return NextResponse.redirect(authUrl);
}

