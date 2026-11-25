import { NextRequest, NextResponse } from 'next/server';
import { connectAuthFailureResponse, resolveConnectPrincipal } from '@/lib/socials/connect-auth';
import { signConnectState } from '@/lib/socials/oauth-state';
import { captureSocialConnectStarted } from '@/lib/social-connect-analytics';
import { connectOriginFor, markConnectOrigin } from '@/lib/socials/connect-origin';
import { refuseConnectAtAccountLimit } from '@/lib/socials/connect-limit-precheck';
import { isConnectComingSoon } from '@/lib/connections/connect-intent';
import { isComingSoonExempt } from '@/lib/connections/connect-intent-server';
import { respondToConnectFailure } from '@/lib/socials/provider-error';
import { tiktokConnectScope } from '@/lib/socials/tiktok-scopes';
import { forceLoginParams } from '@/lib/socials/switch-account';

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const auth = await resolveConnectPrincipal(searchParams);
  if (!auth.ok) {
    return connectAuthFailureResponse(auth, request.nextUrl);
  }
  const { userId, workspaceId, surface, clientLinkId } = auth.principal;
  const onboarding = searchParams.get('onboarding') === 'true';
  const reauthenticate = searchParams.get('reauthenticate') === 'true';
  const reauthAccountId = reauthenticate ? searchParams.get('accountId') || null : null;
  // "Use a different account", or a connect right after a disconnect: show
  // TikTok's authorization page instead of skipping it for the logged-in
  // session (`switch-account.ts`). Every other connect keeps the fast path.
  const switchAccount = searchParams.get('switchAccount') === 'true';

  // New connects are held while TikTok is in `COMING_SOON_PLATFORMS`. The UI
  // then offers no button; this catches a `?connect=tiktok` link or an MCP connect URL minted before the change.
  // A reconnect of an account that already exists still goes through.
  if (isConnectComingSoon('tiktok', isComingSoonExempt(userId)) && !reauthenticate) {
    return respondToConnectFailure({ platform: 'tiktok', workspaceId, userId, code: 'tiktok_coming_soon' });
  }

  // At the limit already: say so now, not after the provider's login or form.
  const limitRefusal = await refuseConnectAtAccountLimit({ principal: auth.principal, platform: 'tiktok', searchParams });
  if (limitRefusal) return limitRefusal;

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
    clientLinkId,
    workspaceId,
    userId,
    onboarding,
    reauthAccountId,
  })
  if (!state) {
    return NextResponse.json({ error: 'Server not configured' }, { status: 500 })
  }

  // Publish and analytics scopes; see src/lib/socials/tiktok-scopes.ts.
  const scope = tiktokConnectScope();

  // TikTok OAuth 2.0 authorization URL
  // Docs: https://developers.tiktok.com/doc/content-posting-api-get-started/
  const authUrl = `https://www.tiktok.com/v2/auth/authorize/` +
    `?client_key=${encodeURIComponent(clientId)}` +
    `&redirect_uri=${encodeURIComponent(redirectUri)}` +
    `&response_type=code` +
    `&scope=${encodeURIComponent(scope)}` +
    `&state=${encodeURIComponent(state)}` +
    Object.entries(switchAccount ? forceLoginParams('tiktok') : {})
      .map(([key, value]) => `&${key}=${encodeURIComponent(value)}`)
      .join('');

  // Intent, recorded before we hand off to tiktok. Without this the
  // consent-screen drop-off is invisible: a user who never clicked and a
  // user who clicked and bailed both produce no event at all.
  await captureSocialConnectStarted({
    userId,
    workspaceId,
    platform: 'tiktok',
    isReconnect: reauthenticate,
    surface,
    switchAccount,
  });

  return markConnectOrigin(NextResponse.redirect(authUrl), connectOriginFor(surface, searchParams));
}

