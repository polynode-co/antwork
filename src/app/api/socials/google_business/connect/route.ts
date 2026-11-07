import { NextRequest, NextResponse } from 'next/server';
import { connectAuthFailureResponse, resolveConnectPrincipal } from '@/lib/socials/connect-auth';
import { signConnectState } from '@/lib/socials/oauth-state';
import { captureSocialConnectStarted } from '@/lib/social-connect-analytics';
import { connectOriginFor, markConnectOrigin } from '@/lib/socials/connect-origin';
import { refuseConnectAtAccountLimit } from '@/lib/socials/connect-limit-precheck';
import { GOOGLE_BUSINESS_SCOPE, googleBusinessRedirectUri } from '@/lib/platforms/google-business/token';
import { canUsePlatformById } from '@/lib/platforms/gated-server';

/**
 * Start a Google Business Profile connect: Google's consent for
 * `business.manage`, offline, so the callback gets a refresh token.
 *
 * The platform key is `google_business`, so this route and the picker's
 * (`accounts`, `select`) live under `/api/socials/google_business/`, where
 * every client builds `/api/socials/<platform>/…`. Only the callback sits at
 * `/api/socials/google-business/callback`, the redirect URI registered on the
 * OAuth clients.
 *
 * A user who declines on Google's screen comes back with `access_denied`,
 * which the callback records as a cancelled connect.
 */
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

  // Refused while the platform is gated (`platforms/gated.ts`): a gated
  // platform lets only its allowlisted testers through, never a client link.
  if (!(await canUsePlatformById('google_business', clientLinkId ? `client:${clientLinkId}` : userId))) {
    return NextResponse.redirect(
      `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=platform_unavailable&platform=google_business`
    );
  }

  // At the limit already: say so now, not after the provider's login or form.
  const limitRefusal = await refuseConnectAtAccountLimit({ principal: auth.principal, platform: 'google_business', searchParams });
  if (limitRefusal) return limitRefusal;

  const clientId = process.env.GOOGLE_BUSINESS_CLIENT_ID;
  if (!clientId) {
    return NextResponse.redirect(
      `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=google_business_config_missing`
    );
  }

  const state = signConnectState({
    clientLinkId,
    workspaceId,
    userId,
    onboarding,
    reauthAccountId,
  });
  if (!state) {
    return NextResponse.json({ error: 'Server not configured' }, { status: 500 });
  }

  // `select_account` so a user with several Google identities picks the one
  // that manages the business; `consent` so Google returns a refresh token
  // even to someone who connected before.
  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', googleBusinessRedirectUri());
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('scope', GOOGLE_BUSINESS_SCOPE);
  authUrl.searchParams.set('access_type', 'offline');
  authUrl.searchParams.set('include_granted_scopes', 'true');
  authUrl.searchParams.set('prompt', 'consent select_account');
  authUrl.searchParams.set('state', state);

  await captureSocialConnectStarted({
    userId,
    workspaceId,
    platform: 'google_business',
    isReconnect: reauthenticate,
    surface,
  });

  return markConnectOrigin(NextResponse.redirect(authUrl.toString()), connectOriginFor(surface, searchParams));
}
