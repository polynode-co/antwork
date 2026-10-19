import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { connectAuthFailureResponse, resolveConnectPrincipal } from '@/lib/socials/connect-auth';
import { signConnectState } from '@/lib/socials/oauth-state';
import { captureSocialConnectStarted } from '@/lib/social-connect-analytics';
import { connectOriginFor, markConnectOrigin } from '@/lib/socials/connect-origin';
import { isConnectComingSoon } from '@/lib/connections/connect-intent';
import { respondToConnectFailure } from '@/lib/socials/provider-error';

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const auth = await resolveConnectPrincipal(searchParams);
  if (!auth.ok) {
    return connectAuthFailureResponse(auth, request.nextUrl);
  }
  const { userId, workspaceId, surface } = auth.principal;
  const onboarding = searchParams.get('onboarding') === 'true';
  const reauthenticate = searchParams.get('reauthenticate') === 'true';
  const reauthAccountId = reauthenticate ? searchParams.get('accountId') || null : null;

  // New connects are held while TikTok is in `COMING_SOON_PLATFORMS`. The UI
  // then offers no button; this catches a `?connect=tiktok` link or an MCP connect URL minted before the change.
  // A reconnect of an account that already exists still goes through.
  if (isConnectComingSoon('tiktok', userId) && !reauthenticate) {
    return respondToConnectFailure({ platform: 'tiktok', workspaceId, userId, code: 'tiktok_coming_soon' });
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

  const clientId = process.env.TIKTOK_CLIENT_ID;
  const redirectUri = `${process.env.APP_URL}/api/socials/tiktok/callback`;

  if (!clientId || !redirectUri) {
    const redirectUrl = workspaceId
      ? `${process.env.APP_URL}/workspace/${workspaceId}/analytics?error=tiktok_config_missing`
      : `${process.env.APP_URL}/home?error=tiktok_config_missing`;
    return NextResponse.redirect(redirectUrl);
  }

  // Store state in query params for verification in callback
  const state = signConnectState({
    workspaceId,
    userId,
    onboarding,
    reauthAccountId,
  })
  if (!state) {
    return NextResponse.json({ error: 'Server not configured' }, { status: 500 })
  }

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

  // Intent, recorded before we hand off to tiktok. Without this the
  // consent-screen drop-off is invisible: a user who never clicked and a
  // user who clicked and bailed both produce no event at all.
  await captureSocialConnectStarted({
    userId,
    workspaceId,
    platform: 'tiktok',
    isReconnect: reauthenticate,
    surface,
  });

  return markConnectOrigin(NextResponse.redirect(authUrl), connectOriginFor(surface, searchParams));
}

