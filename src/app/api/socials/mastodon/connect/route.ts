import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { connectAuthFailureResponse, resolveConnectPrincipal } from '@/lib/socials/connect-auth';
import { signConnectState } from '@/lib/socials/oauth-state';
import { captureSocialConnectStarted } from '@/lib/social-connect-analytics';
import { connectOriginFor, markConnectOrigin } from '@/lib/socials/connect-origin';
import { refuseConnectAtAccountLimit } from '@/lib/socials/connect-limit-precheck';
import { instanceHost, normalizeInstance } from '@/lib/platforms/mastodon/api';

export const dynamic = 'force-dynamic';

/**
 * Mastodon connect start.
 *
 * Every Mastodon server is its own OAuth provider, so before there is a login
 * to send anyone to we need to know which server. This route authenticates
 * the principal, as every connect route does, and redirects to our own form,
 * `/connect/mastodon/server`, carrying the signed `state`. The form posts
 * the state and the server name to `/api/socials/mastodon/authorize`, which
 * hands back that server's consent screen. A reconnect passes the account's
 * server along (`instance`), so the form opens filled in.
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
    const limitRefusal = await refuseConnectAtAccountLimit({ principal: auth.principal, platform: 'mastodon', searchParams });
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
      platform: 'mastodon',
      isReconnect: reauthenticate,
      surface,
    });

    const formUrl = new URL('/connect/mastodon/server', process.env.APP_URL);
    formUrl.searchParams.set('state', state);
    const instance = normalizeInstance(searchParams.get('instance'));
    if (instance) formUrl.searchParams.set('instance', instanceHost(instance));
    return markConnectOrigin(NextResponse.redirect(formUrl.toString()), connectOriginFor(surface, searchParams));
  } catch (error) {
    return serverErrorResponse(error, 'api.socials.mastodon.connect', {
      body: { error: 'Failed to start the Mastodon connection' },
    });
  }
}
