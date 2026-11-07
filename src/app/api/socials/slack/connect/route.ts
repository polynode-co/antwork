import { NextRequest, NextResponse } from 'next/server';
import { connectAuthFailureResponse, resolveConnectPrincipal } from '@/lib/socials/connect-auth';
import { signConnectState } from '@/lib/socials/oauth-state';
import { captureSocialConnectStarted } from '@/lib/social-connect-analytics';
import { connectOriginFor, markConnectOrigin } from '@/lib/socials/connect-origin';
import { refuseConnectAtAccountLimit } from '@/lib/socials/connect-limit-precheck';
import { canUsePlatformById } from '@/lib/platforms/gated-server';
import { slackAppConfig } from '@/lib/slack/api';
import { SLACK_PUBLISH_USER_SCOPES, slackPublishRedirectUri } from '@/lib/platforms/slack/api';

/**
 * Start a Slack connect: Slack's consent for the person's own user scopes
 * (`user_scope`, no bot `scope`), so what Antwork publishes appears as them.
 * The callback lists their channels and the picker on Connections asks which
 * to connect, one account per channel.
 *
 * The same Slack app as the notifications install (`/api/slack/oauth/*`), with
 * its own redirect URI; the two never share a token or a document.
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

  // Refused while the platform is gated (`platforms/gated.ts`): only its
  // allowlisted testers, never a client link.
  if (!(await canUsePlatformById('slack', clientLinkId ? `client:${clientLinkId}` : userId))) {
    return NextResponse.redirect(
      `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=platform_unavailable&platform=slack`
    );
  }

  // At the limit already: say so now, not after the provider's login or form.
  const limitRefusal = await refuseConnectAtAccountLimit({ principal: auth.principal, platform: 'slack', searchParams });
  if (limitRefusal) return limitRefusal;

  const config = slackAppConfig();
  if (!config) {
    return NextResponse.redirect(`${process.env.APP_URL}/workspace/${workspaceId}/connections?error=slack_config_missing`);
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

  const authUrl = new URL('https://slack.com/oauth/v2/authorize');
  authUrl.searchParams.set('client_id', config.clientId);
  authUrl.searchParams.set('user_scope', SLACK_PUBLISH_USER_SCOPES.join(','));
  authUrl.searchParams.set('redirect_uri', slackPublishRedirectUri());
  authUrl.searchParams.set('state', state);

  await captureSocialConnectStarted({
    userId,
    workspaceId,
    platform: 'slack',
    isReconnect: reauthenticate,
    surface,
  });

  return markConnectOrigin(NextResponse.redirect(authUrl.toString()), connectOriginFor(surface, searchParams));
}
