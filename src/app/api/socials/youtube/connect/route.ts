import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { connectAuthFailureResponse, resolveConnectPrincipal } from '@/lib/socials/connect-auth';
import { signConnectState } from '@/lib/socials/oauth-state';
import { captureSocialConnectStarted } from '@/lib/social-connect-analytics';
import { connectOriginFor, markConnectOrigin } from '@/lib/socials/connect-origin';
import { youtubeConnectScope } from '@/lib/socials/youtube-scopes';
import { YOUTUBE_CHANNEL_RECOVERY } from '@/lib/socials/youtube-channel-recovery';

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const auth = await resolveConnectPrincipal(searchParams);
  if (!auth.ok) {
    return connectAuthFailureResponse(auth, request.nextUrl);
  }
  const { userId, workspaceId, surface, clientLinkId } = auth.principal;
  const onboarding = searchParams.get('onboarding') === 'true';
  // Reauth context — see linkedin/connect/route.ts for the rationale.
  const reauthenticate = searchParams.get('reauthenticate') === 'true';
  const reauthAccountId = reauthenticate ? searchParams.get('accountId') || null : null;


  // Check account limit during onboarding (5 accounts max)
  if (onboarding) {
    try {
      const adminDb = getAdminDb();
      const activeAccountsSnapshot = await adminDb
        .collection('social_accounts')
        .where('workspaceId', '==', workspaceId)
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

  const clientId = process.env.YOUTUBE_CLIENT_ID;
  const redirectUri = `${process.env.APP_URL}/api/socials/youtube/callback`;

  if (!clientId) {
    // Redirect to socials page with error, or home if workspaceId not available
    const redirectUrl = workspaceId
      ? `${process.env.APP_URL}/workspace/${workspaceId}/analytics?error=youtube_config_missing`
      : `${process.env.APP_URL}/home?error=youtube_config_missing`;
    return NextResponse.redirect(redirectUrl);
  }

  // Store state in query params for verification in callback
  const state = signConnectState({
    clientLinkId,
    workspaceId,
    userId,
    onboarding,
    reauthAccountId,
  })
  if (!state) {
    return NextResponse.json({ error: 'Server not configured' }, { status: 500 })
  }

  // youtube.upload (publish), youtube.readonly (channel info, video URLs,
  // comments) and yt-analytics.readonly for everyone; youtube.force-ssl
  // (replying to comments), a sensitive scope, only for the accounts
  // src/lib/socials/youtube-scopes.ts allows.
  const scope = youtubeConnectScope(userId);

  // Force OAuth consent screen to always show, even if user has previously granted permissions
  // prompt=consent forces the consent screen to appear every time
  // prompt=select_account shows account picker to allow user to choose which Google account to use
  // Using both ensures user sees both account selection and consent screens
  const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?` +
    `client_id=${encodeURIComponent(clientId)}&` +
    `redirect_uri=${encodeURIComponent(redirectUri)}&` +
    `response_type=code&` +
    `scope=${encodeURIComponent(scope)}&` +
    `access_type=offline&` +
    `prompt=consent+select_account&` +
    `state=${encodeURIComponent(state)}`;

  // Intent, recorded before we hand off to youtube. Without this the
  // consent-screen drop-off is invisible: a user who never clicked and a
  // user who clicked and bailed both produce no event at all.
  await captureSocialConnectStarted({
    userId,
    workspaceId,
    platform: 'youtube',
    isReconnect: reauthenticate,
    surface,
    // A retry from the no-channel panel. Allowlisted: the value lands in an
    // event property and nothing else may put arbitrary text there.
    recovery: searchParams.get('recovery') === YOUTUBE_CHANNEL_RECOVERY ? YOUTUBE_CHANNEL_RECOVERY : undefined,
  });

  return markConnectOrigin(NextResponse.redirect(authUrl), connectOriginFor(surface, searchParams));
}

