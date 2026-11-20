import { NextRequest, NextResponse } from 'next/server';
import { withRouteErrorReporting } from '@/lib/api-error';
import { CONNECT_PARAM, parseConnectIntent } from '@/lib/connections/connect-intent';
import { resolveConnectShortCode } from '@/lib/connections/connect-short-links';

/** Firestore auto-ids, and nothing that could carry a path or a host. */
const WORKSPACE_ID = /^[A-Za-z0-9]{1,40}$/;

/**
 * GET /api/c/{code}/{platform}: a short connect link (`copyUrls` in MCP
 * get_connection_urls) forwarded to `/connect/{platform}` with the query
 * string its code holds (`connect-short-links.ts`). The landing page and the
 * connect route do the rest, exactly as for the long link.
 *
 * A code past its token's expiry sends the user to sign in and land on that
 * workspace's Connections with the connect restarted, as an expired long link
 * does (`connectAuthFailureResponse`); an unknown code goes to sign-in.
 *
 * Every answer carries `X-Robots-Tag: noindex`. robots.txt already disallows
 * `/api/*`, but a link pasted somewhere public can still be indexed as
 * "Indexed, though blocked" (#3146); the header
 * keeps any crawler that does fetch it from listing a personal connect link.
 */
function redirect(url: string): NextResponse {
  const response = NextResponse.redirect(url);
  response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  return response;
}

export const GET = withRouteErrorReporting(
  'api.connect_short_link',
  async (_request: NextRequest, props: { params: Promise<{ code: string; platform: string }> }) => {
    const { code, platform: raw } = await props.params;
    const base = process.env.APP_URL || 'https://antwork.io';
    const platform = parseConnectIntent(raw);
    const found = platform ? await resolveConnectShortCode(code) : ({ ok: false, reason: 'unknown' } as const);
    if (found.ok) return redirect(`${base}/connect/${platform}?${found.query}`);
    if (found.reason === 'expired' && WORKSPACE_ID.test(found.workspaceId)) {
      const returnUrl = `/workspace/${found.workspaceId}/connections?${CONNECT_PARAM}=${platform}`;
      return redirect(`${base}/login?returnUrl=${encodeURIComponent(returnUrl)}`);
    }
    return redirect(`${base}/login`);
  }
);
