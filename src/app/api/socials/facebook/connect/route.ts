import { randomUUID } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { connectAuthFailureResponse, resolveConnectPrincipal } from '@/lib/socials/connect-auth';
import { captureSocialConnectStarted } from '@/lib/social-connect-analytics';
import { forceLoginParams } from '@/lib/socials/switch-account';
import { connectOriginFor, markConnectLoginType, markConnectOrigin } from '@/lib/socials/connect-origin';
import { refuseConnectAtAccountLimit } from '@/lib/socials/connect-limit-precheck';
import { connectDeviceFromRequest } from '@/lib/socials/connect-device';
import {
  FACEBOOK_AUTO_BUSINESS,
  FACEBOOK_DECLINE_GUIDE,
  FACEBOOK_NO_NEW_PAGE_GUIDE,
  FACEBOOK_PAGES_LOST_GUIDE,
  FACEBOOK_PAGE_RECOVERY,
  KEEP_PAGES_PARAM,
  PAGES_NOTED_PARAM,
} from '@/lib/socials/facebook-page-recovery';
import { hasFacebookPagesToKeep } from '@/lib/socials/facebook-lost-pages';
import { CLIENT_CONNECT_COOKIE, parseClientConnectCookie } from '@/lib/client-links/connect-return';
import { recentlyFoundNoFacebookPages } from '@/lib/socials/facebook-no-pages';
import { facebookDialogUrl } from '@/lib/socials/facebook-connect-dialog';
import { facebookLoginVariant } from '@/lib/socials/facebook-login-variant';
import { shouldRepickFacebookPages } from '@/lib/socials/facebook-repick-pages';

/** The Connections panels whose retry may name itself as `recovery`. */
const PANEL_RECOVERIES = [
  FACEBOOK_PAGE_RECOVERY,
  FACEBOOK_DECLINE_GUIDE,
  FACEBOOK_NO_NEW_PAGE_GUIDE,
  FACEBOOK_PAGES_LOST_GUIDE,
] as const;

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
  // "Use a different account": the one case that asks Facebook for a fresh
  // login. See src/lib/socials/switch-account.ts.
  const switchAccount = searchParams.get('switchAccount') === 'true';


  // At the limit already: say so now, not after the provider's login or form.
  // Device, OS, in-app browser and AI client, for every connect event (`connect-device.ts`).
  const device = connectDeviceFromRequest(request);
  const limitRefusal = await refuseConnectAtAccountLimit({ principal: auth.principal, platform: 'facebook', searchParams, device });
  if (limitRefusal) return limitRefusal;

  if (!process.env.FACEBOOK_CLIENT_ID) {
    return NextResponse.json(
      { error: 'Facebook client ID not configured' },
      { status: 500 }
    );
  }

  // Meta's picker can drop the Pages already connected. Connections says so in
  // a dialog before it comes here; a link from an AI's chat or a client link
  // has no Antwork screen in front, so it goes by the connect page once first.
  if (
    surface !== 'web' &&
    !switchAccount &&
    searchParams.get(PAGES_NOTED_PARAM) !== '1' &&
    (await hasFacebookPagesToKeep({ workspaceId, reauthAccountId }))
  ) {
    const query = new URLSearchParams(searchParams);
    query.set(KEEP_PAGES_PARAM, '1');
    const client =
      surface === 'client_link'
        ? parseClientConnectCookie(request.cookies.get(CLIENT_CONNECT_COOKIE)?.value)
        : null;
    return NextResponse.redirect(
      `${process.env.APP_URL}${client?.locale === 'es' ? '/es' : ''}/connect/facebook?${query}`
    );
  }

  // Facebook Login or Unified Login (`facebook-login-variant.ts`). Unified is
  // already business login, with a portfolio picker and every Page it holds,
  // so none of the business-access escalation below applies to it.
  const login = await facebookLoginVariant(userId, {
    workspaceId,
    clientLinkId,
    isReconnect: reauthenticate,
    reauthAccountId,
  });
  const unified = login.variant === 'unified';

  // Asked for explicitly (the no-Pages panel's retry), or because this user's
  // last plain connect came back with no Pages: pressing Connect again would
  // re-send the same plain grant and get zero Pages again.
  const askedForBusiness = !unified && searchParams.get('businessAccess') === 'true';
  const autoBusiness = !unified && !askedForBusiness && (await recentlyFoundNoFacebookPages(userId));
  const businessAccess = askedForBusiness || autoBusiness;

  // Facebook permissions for page management (facebookConnectScopes):
  // pages_show_list: Required to retrieve pages via /me/accounts endpoint
  // pages_manage_posts: Required to post to pages
  // pages_read_engagement: Required to read post reactions, comments, shares, and insights
  // read_insights: Required for post insights (impressions, engaged users).
  // pages_manage_engagement + pages_read_user_content: comments, asked only
  // for the accounts meta-comments-scopes.ts allows.
  //
  // business_management is NOT asked for by default, and that is the point. It is
  // genuinely required for pages owned by a Business portfolio — without it
  // /me/accounts returns 0 of them — but asking for it flips Meta into Business
  // Login (`is_business_login=1` comes back on the dialog), which adds a
  // portfolio-selection wizard in front of every user, including the ones who
  // just have a personal page and no portfolio at all, and a connect can be
  // abandoned there before facebook/callback is ever reached. So:
  // ask for the plain page scopes
  // first, and when they come back with no Pages the callback goes straight on
  // to the dialog again with business access (see the callback).

  // No `auth_type`. It used to be pinned to `reauthenticate`, which forces a
  // password re-entry on every attempt even for a user already logged into
  // Facebook — a hard stop on mobile, where the password is in a manager the
  // in-app browser cannot reach. `rerequest` on the reconnect path is the
  // documented way to re-ask for permissions the user previously declined, and
  // costs no password prompt.
  //
  // The exception is an explicit account switch, where showing the login screen
  // is the point: without it Facebook hands back whoever is logged in.
  //
  // A new connect from someone Meta already holds a grant for also gets
  // `rerequest`: otherwise Meta reuses the Pages ticked the first time and
  // a second Page can never be added (`facebook-repick-pages.ts`).
  const repickPages =
    !switchAccount && !reauthenticate && (await shouldRepickFacebookPages({ userId, workspaceId }));
  const authType = switchAccount
    ? forceLoginParams('facebook').auth_type
    : reauthenticate || repickPages ? 'rerequest' : null;

  // One id for the whole connect, so the plain leg and the business leg the
  // callback may add read as one attempt in the funnel.
  const flowId = randomUUID();

  // The signed state. `businessAccess` rides along so the callback can tell
  // "no pages, and we never asked for business access" (go on to it) from "no
  // pages even with it" (the user really has no page).
  const authUrl = facebookDialogUrl(
    {
      clientLinkId,
      workspaceId,
      userId,
      onboarding,
      reauthAccountId,
      businessAccess,
      surface,
      flowId,
      loginType: login.variant,
      loginVariantSource: login.source,
    },
    { authType }
  );
  if (!authUrl) {
    return NextResponse.json({ error: 'Server not configured' }, { status: 500 })
  }

  // Intent, recorded before we hand off to facebook. Without this the
  // consent-screen drop-off is invisible: a user who never clicked and a
  // user who clicked and bailed both produce no event at all.
  await captureSocialConnectStarted({
    userId,
    workspaceId,
    platform: 'facebook',
    isReconnect: reauthenticate,
    surface,
    switchAccount,
    // Whether Meta was asked for `business_management`. The no-Pages panel's
    // retry asks for it; without this on the event, a retry that loops on
    // zero Pages cannot be told from one that escalated.
    businessAccess,
    // A retry from the no-Pages panel or the decline guide. Allowlisted: the
    // value lands in an event property and nothing else may put arbitrary text there.
    recovery: autoBusiness
      ? FACEBOOK_AUTO_BUSINESS
      : PANEL_RECOVERIES.find((r) => r === searchParams.get('recovery')),
    flowId,
    loginType: login.variant,
    loginVariantSource: login.source,
    device,
  });

  return markConnectLoginType(
    markConnectOrigin(NextResponse.redirect(authUrl), connectOriginFor(surface, searchParams)),
    'facebook',
    login.variant
  );
}

