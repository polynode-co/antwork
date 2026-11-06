import { NextRequest, NextResponse } from 'next/server';
import { connectAuthFailureResponse, resolveConnectPrincipal } from '@/lib/socials/connect-auth';
import { signConnectState } from '@/lib/socials/oauth-state';
import { captureSocialConnectStarted } from '@/lib/social-connect-analytics';
import { forceLoginParams } from '@/lib/socials/switch-account';
import { connectOriginFor, markConnectOrigin } from '@/lib/socials/connect-origin';
import {
  INSTAGRAM_UNIFIED_CALLBACK_PATH,
  instagramUnifiedAuthUrl,
  instagramUnifiedLoginFor,
} from '@/lib/socials/instagram-unified-login';

/**
 * Connect Instagram through Unified Login (`instagram-unified-login.ts`).
 * Reached from `/api/socials/instagram/connect`, which sends only the
 * allowlisted testers here; anyone else who lands here directly is sent back
 * to the ordinary Instagram Login connect with the same parameters.
 */
export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const auth = await resolveConnectPrincipal(searchParams);
  if (!auth.ok) {
    return connectAuthFailureResponse(auth, request.nextUrl);
  }
  const { userId, workspaceId, surface, clientLinkId } = auth.principal;

  if (!instagramUnifiedLoginFor(userId, clientLinkId)) {
    return NextResponse.redirect(`${process.env.APP_URL}/api/socials/instagram/connect?${searchParams}`);
  }

  const onboarding = searchParams.get('onboarding') === 'true';
  const reauthenticate = searchParams.get('reauthenticate') === 'true';
  const reauthAccountId = reauthenticate ? searchParams.get('accountId') || null : null;
  // "Use a different account": the Facebook login screen, since this dialog
  // is Facebook's. See src/lib/socials/switch-account.ts.
  const switchAccount = searchParams.get('switchAccount') === 'true';

  // The onboarding account pre-check ran in instagram/connect before the
  // redirect here; the limit is enforced again in the callback.

  // The Meta app, not the Instagram app: Unified Login is Facebook Login for Business.
  const clientId = process.env.FACEBOOK_CLIENT_ID;
  if (!clientId) {
    return NextResponse.json({ error: 'Facebook client ID not configured' }, { status: 500 });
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

  const authUrl = instagramUnifiedAuthUrl({
    clientId,
    redirectUri: `${process.env.APP_URL}${INSTAGRAM_UNIFIED_CALLBACK_PATH}`,
    state,
    // No `rerequest` on a reconnect: the configuration, not `scope`, fixes
    // the permissions asked for.
    authType: switchAccount ? forceLoginParams('facebook').auth_type : null,
  });

  await captureSocialConnectStarted({
    userId,
    workspaceId,
    platform: 'instagram',
    isReconnect: reauthenticate,
    surface,
    switchAccount,
  });

  return markConnectOrigin(NextResponse.redirect(authUrl), connectOriginFor(surface, searchParams));
}
