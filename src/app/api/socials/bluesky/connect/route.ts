import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { connectAuthFailureResponse, resolveConnectPrincipal } from '@/lib/socials/connect-auth';
import { signConnectState } from '@/lib/socials/oauth-state';
import { captureSocialConnectStarted } from '@/lib/social-connect-analytics';
import { connectOriginFor, markConnectOrigin } from '@/lib/socials/connect-origin';
import { refuseConnectAtAccountLimit } from '@/lib/socials/connect-limit-precheck';

export const dynamic = 'force-dynamic';

/**
 * Bluesky connect start.
 *
 * Bluesky has no OAuth consent screen we use (v1 is app passwords), so where
 * every other platform redirects to the provider, this redirects to our own
 * sign-in form, `/connect/bluesky/sign-in`. Everything before the redirect is
 * the same as the OAuth routes: the principal is authenticated here, from the
 * MCP token or the web ticket, and carried in the same signed `state` the
 * OAuth callbacks verify. The form posts that state back with the handle and
 * app password; the form itself grants nothing.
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
    const limitRefusal = await refuseConnectAtAccountLimit({ principal: auth.principal, platform: 'bluesky', searchParams });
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
      platform: 'bluesky',
      isReconnect: reauthenticate,
      surface,
    });

    const formUrl = new URL('/connect/bluesky/sign-in', process.env.APP_URL);
    formUrl.searchParams.set('state', state);
    return markConnectOrigin(NextResponse.redirect(formUrl.toString()), connectOriginFor(surface, searchParams));
  } catch (error) {
    return serverErrorResponse(error, 'api.socials.bluesky.connect', {
      body: { error: 'Failed to start the Bluesky connection' },
    });
  }
}
