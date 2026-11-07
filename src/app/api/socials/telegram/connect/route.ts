import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { connectAuthFailureResponse, resolveConnectPrincipal } from '@/lib/socials/connect-auth';
import { signConnectState } from '@/lib/socials/oauth-state';
import { captureSocialConnectStarted } from '@/lib/social-connect-analytics';
import { connectOriginFor, markConnectOrigin } from '@/lib/socials/connect-origin';
import { refuseConnectAtAccountLimit } from '@/lib/socials/connect-limit-precheck';

export const dynamic = 'force-dynamic';

/**
 * Telegram connect start.
 *
 * Telegram has no consent screen: a channel is connected by adding Antwork's
 * bot to it as an administrator, then naming the channel. So, like Bluesky,
 * this redirects to our own form, `/connect/telegram/sign-in`, with the
 * principal authenticated here (MCP token or web ticket) and carried in the
 * same signed `state` the OAuth callbacks verify. The form posts that state
 * back with the channel; the form itself grants nothing.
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
    const limitRefusal = await refuseConnectAtAccountLimit({ principal: auth.principal, platform: 'telegram', searchParams });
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
      platform: 'telegram',
      isReconnect: reauthenticate,
      surface,
    });

    const formUrl = new URL('/connect/telegram/sign-in', process.env.APP_URL);
    formUrl.searchParams.set('state', state);
    // The bot to add, for the form's copy. Public: it is the bot's @username.
    const bot = process.env.TELEGRAM_BOT_USERNAME?.trim().replace(/^@/, '');
    if (bot) formUrl.searchParams.set('bot', bot);
    return markConnectOrigin(NextResponse.redirect(formUrl.toString()), connectOriginFor(surface, searchParams));
  } catch (error) {
    return serverErrorResponse(error, 'api.socials.telegram.connect', {
      body: { error: 'Failed to start the Telegram connection' },
    });
  }
}
