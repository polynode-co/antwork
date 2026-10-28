import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { callerIp, rateLimit } from '@/lib/rate-limit';
import { resolveClientLinkToken } from '@/lib/client-links/client-links';
import {
  CLIENT_CONNECT_COOKIE,
  CLIENT_CONNECT_MAX_AGE_SECONDS,
  clientConnectCookieValue,
} from '@/lib/client-links/connect-return';
import { isClientConnectPlatform } from '@/lib/client-links/platforms';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';

export const dynamic = 'force-dynamic';

const STARTS_PER_WINDOW = 20;
const WINDOW_MS = 10 * 60_000;

/**
 * GET /api/client/[token]/connect/[platform]: a client starts connecting one
 * of their own accounts from their client link (Agency), with no login.
 *
 * Checks the link (live, `connect` scope, owner on Agency), records
 * `connect_link_opened` with `connect_surface: 'client_link'`, leaves the
 * return cookie (`connect-return.ts`) so the callback's landing comes back to
 * the client's pages, and hands over to the platform's ordinary connect route
 * with `clientToken`, which `resolveConnectPrincipal` turns into the owner as
 * principal. From there it is the same flow, billing and callback as any
 * connect: an account above the plan's included ones is an extra on the
 * owner's subscription, as for a member.
 *
 * `?locale=es` keeps the pages after it in Spanish.
 */
export async function GET(request: NextRequest, props: { params: Promise<{ token: string; platform: string }> }) {
  const { token, platform } = await props.params;
  const locale = request.nextUrl.searchParams.get('locale') === 'es' ? 'es' : 'en';
  const back = `${process.env.APP_URL}${locale === 'es' ? '/es' : ''}/client/${encodeURIComponent(token)}`;

  if (!rateLimit(`client-connect:${callerIp(request.headers) ?? token.slice(0, 24)}`, STARTS_PER_WINDOW, WINDOW_MS).allowed) {
    // error-reporting: log-only — the limiter working; the page says try again
    return NextResponse.redirect(`${back}/connected?error=rate_limited`);
  }

  let workspaceId: string | undefined;
  try {
    if (!isClientConnectPlatform(platform)) {
      return NextResponse.json({ error: 'Unknown network', code: 'not_found' }, { status: 404 });
    }
    const link = await resolveClientLinkToken(token, 'connect');
    // error-reporting: log-only — a dead link goes back to its page, which 404s
    if (!link) return NextResponse.redirect(back);
    workspaceId = link.workspaceId;

    await captureServer(link.ownerId, EVENTS.CONNECT_LINK_OPENED, {
      // `surface` itself is stamped by `captureServer`; the connect events
      // carry where the connect came from as `connect_surface`.
      connect_surface: 'client_link',
      action: 'continue',
      platform,
      workspace_id: link.workspaceId,
      client_link_id: link.id,
    });

    const target = new URL(`${process.env.APP_URL}/api/socials/${platform}/connect`);
    target.searchParams.set('clientToken', token);
    const response = NextResponse.redirect(target.toString());
    response.cookies.set(CLIENT_CONNECT_COOKIE, clientConnectCookieValue({ workspaceId: link.workspaceId, locale, token }), {
      path: '/',
      maxAge: CLIENT_CONNECT_MAX_AGE_SECONDS,
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
    });
    return response;
  } catch (error) {
    return serverErrorResponse(error, 'api.client.connect', {
      body: { error: 'Could not start connecting this account. Please try again.' },
      workspaceId,
      platform,
    });
  }
}
