import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { connectAuthFailureResponse, resolveConnectPrincipal } from '@/lib/socials/connect-auth';
import { signConnectState } from '@/lib/socials/oauth-state';
import { captureSocialConnectStarted } from '@/lib/social-connect-analytics';
import { connectOriginFor, markConnectOrigin } from '@/lib/socials/connect-origin';
import { refuseConnectAtAccountLimit } from '@/lib/socials/connect-limit-precheck';

export const dynamic = 'force-dynamic';

/**
 * Discord connect start.
 *
 * Discord connects a channel through a webhook the user creates in the
 * server's settings, so, like Bluesky, this redirects to our own form,
 * `/connect/discord/sign-in`, instead of a provider's consent screen. The
 * principal is authenticated here and carried in the same signed `state` the
 * OAuth callbacks verify; the form posts that state back with the webhook URL.
 */
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const auth = await resolveConnectPrincipal(searchParams);
    if (!auth.ok) {
      return connectAuthFailureResponse(auth, request.nextUrl);
    }
    const { userId, workspaceId, surface, clientLinkId } = auth.principal;
    const onboarding = searchParams.get('onboarding') === 'true';
    const reauthenticate = searchParams.get('reauthenticate') === 'true';
    const reauthAccountId = reauthenticate ? searchParams.get('accountId') || null : null;

    // At the limit already: say so now, not after the provider's login or form.
    const limitRefusal = await refuseConnectAtAccountLimit({ principal: auth.principal, platform: 'discord', searchParams });
    if (limitRefusal) return limitRefusal;

    const state = signConnectState({
      clientLinkId,
      userId,
      workspaceId,
      timestamp: Date.now(),
      onboarding,
      reauthAccountId,
    });
    if (!state) {
      return NextResponse.json({ error: 'Server not configured' }, { status: 500 });
    }

    await captureSocialConnectStarted({
      userId,
      workspaceId,
      platform: 'discord',
      isReconnect: reauthenticate,
      surface,
    });

    const formUrl = new URL('/connect/discord/sign-in', process.env.APP_URL);
    formUrl.searchParams.set('state', state);
    return markConnectOrigin(NextResponse.redirect(formUrl.toString()), connectOriginFor(surface, searchParams));
  } catch (error) {
    return serverErrorResponse(error, 'api.socials.discord.connect', {
      body: { error: 'Failed to start the Discord connection' },
    });
  }
}
