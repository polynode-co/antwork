import { NextRequest, NextResponse } from 'next/server';
import { connectAuthFailureResponse, resolveConnectPrincipal } from '@/lib/socials/connect-auth';
import { signConnectState } from '@/lib/socials/oauth-state';
import { captureSocialConnectStarted } from '@/lib/social-connect-analytics';
import { forceLoginParams } from '@/lib/socials/switch-account';
import { connectOriginFor, markConnectOrigin } from '@/lib/socials/connect-origin';
import { refuseConnectAtAccountLimit } from '@/lib/socials/connect-limit-precheck';
import { connectDeviceFromRequest } from '@/lib/socials/connect-device';
import { INSTAGRAM_UNIFIED_CALLBACK_PATH, instagramUnifiedAuthUrl } from '@/lib/socials/instagram-unified-login';
import {
  INSTAGRAM_UNIFIED_HANDOFF_PARAM,
  instagramLoginVariant,
  wantsUnifiedOptIn,
  readUnifiedHandoff,
} from '@/lib/socials/instagram-login-variant';

/**
 * Connect Instagram through Unified Login (`instagram-unified-login.ts`).
 * Reached from `/api/socials/instagram/connect`, which decides the flow
 * (`instagram-login-variant.ts`) and hands the decision over in a signed
 * `igLogin` parameter. Anyone who lands here without one is decided here the
 * same way, and sent back to the ordinary Instagram Login connect with the
 * same parameters when the answer is Instagram Login.
 */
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
  // Device, OS, in-app browser and AI client (`connect-device.ts`); a handoff
  // from instagram/connect forwards its query, `client` included.
  const device = connectDeviceFromRequest(request);

  // A client link is never on Unified Login, whatever a handoff says.
  let source = clientLinkId ? null : readUnifiedHandoff(searchParams.get(INSTAGRAM_UNIFIED_HANDOFF_PARAM), userId);
  // Landed here without the handoff, so instagram/connect's limit pre-check
  // never ran: ask it here, before Facebook's login.
  if (!source) {
    const limitRefusal = await refuseConnectAtAccountLimit({ principal: auth.principal, platform: 'instagram', searchParams, device });
    if (limitRefusal) return limitRefusal;
    const decision = await instagramLoginVariant(userId, {
      workspaceId,
      clientLinkId,
      isReconnect: reauthenticate,
      reauthAccountId,
      optIn: wantsUnifiedOptIn(searchParams),
    });
    if (decision.variant !== 'unified') {
      const back = new URLSearchParams(searchParams);
      back.delete(INSTAGRAM_UNIFIED_HANDOFF_PARAM);
      return NextResponse.redirect(`${process.env.APP_URL}/api/socials/instagram/connect?${back}`);
    }
    source = decision.source;
  }
  // "Use a different account": the Facebook login screen, since this dialog
  // is Facebook's. See src/lib/socials/switch-account.ts.
  const switchAccount = searchParams.get('switchAccount') === 'true';

  // With a handoff, the account-limit pre-check ran in instagram/connect
  // before the redirect here; the limit is enforced again in the callback.

  // The Meta app, not the Instagram app: Unified Login is Facebook Login for Business.
  const clientId = process.env.FACEBOOK_CLIENT_ID;
  if (!clientId) {
    return NextResponse.json({ error: 'Facebook client ID not configured' }, { status: 500 });
  }

  // "Reconnect with Facebook login": an account on Instagram's own login moving
  // here to read other creators, which that login can never do. Kept on the
  // state and the attempt so a decline offers this reconnect again (#496).
  const creatorReads = source === 'opt_in' && reauthAccountId !== null;

  const state = signConnectState({
    clientLinkId,
    workspaceId,
    userId,
    onboarding,
    reauthAccountId,
    ...(creatorReads ? { creatorReads } : {}),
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
    loginType: 'unified',
    loginVariantSource: source,
    creatorReads,
    device,
  });

  return markConnectOrigin(NextResponse.redirect(authUrl), connectOriginFor(surface, searchParams));
}
