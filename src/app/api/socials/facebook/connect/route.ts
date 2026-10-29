import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { connectAuthFailureResponse, resolveConnectPrincipal } from '@/lib/socials/connect-auth';
import { signConnectState } from '@/lib/socials/oauth-state';
import { captureSocialConnectStarted } from '@/lib/social-connect-analytics';
import { forceLoginParams } from '@/lib/socials/switch-account';
import { connectOriginFor, markConnectOrigin } from '@/lib/socials/connect-origin';
import { FACEBOOK_AUTO_BUSINESS, FACEBOOK_PAGE_RECOVERY } from '@/lib/socials/facebook-page-recovery';
import { recentlyFoundNoFacebookPages } from '@/lib/socials/facebook-no-pages';
import { facebookConnectScopes } from '@/lib/socials/facebook-scopes';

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


  // Check account limit during onboarding (5 accounts max)
  if (onboarding) {
    try {
      const adminDb = getAdminDb();
      const activeAccountsSnapshot = await adminDb
        .collection('social_accounts')
        .where('workspaceId', '==', workspaceId)
        .where('isActive', '==', true)
        .get();

      if (activeAccountsSnapshot.size >= 5) {
        const redirectUrl = `${process.env.APP_URL}/home?error=account_limit_reached`;
        return NextResponse.redirect(redirectUrl);
      }
    } catch (error) {
      // error-reporting: log-only — an advisory pre-check that fails open; the
      // limit is enforced again at the point of connection
      console.error('Error checking account limit:', error);
      // Continue with OAuth flow if check fails (fail open)
    }
  }

  const clientId = process.env.FACEBOOK_CLIENT_ID;
    const redirectUri = `${process.env.APP_URL}/api/socials/facebook/callback`;
  
  if (!clientId) {
    return NextResponse.json(
      { error: 'Facebook client ID not configured' },
      { status: 500 }
    );
  }

  // Asked for explicitly (the no-Pages panel's retry), or because this user's
  // last plain connect came back with no Pages: pressing Connect again would
  // re-send the same plain grant and get zero Pages again.
  const askedForBusiness = searchParams.get('businessAccess') === 'true';
  const autoBusiness = !askedForBusiness && (await recentlyFoundNoFacebookPages(userId));
  const businessAccess = askedForBusiness || autoBusiness;

  // Store state in query params for verification in callback.
  // `businessAccess` rides along so the callback can tell "no pages, and we
  // never asked for business access" (escalate) from "no pages even with it"
  // (the user really has no page).
  const state = signConnectState({
    clientLinkId,
    workspaceId,
    userId,
    onboarding,
    reauthAccountId,
    businessAccess,
  })
  if (!state) {
    return NextResponse.json({ error: 'Server not configured' }, { status: 500 })
  }

  // Facebook permissions for page management
  // pages_show_list: Required to retrieve pages via /me/accounts endpoint
  // pages_manage_posts: Required to post to pages
  // pages_read_engagement: Required to read post reactions, comments, shares, and insights
  // read_insights: Required for post insights (impressions, engaged users).
  // pages_manage_engagement + pages_read_user_content: comments, asked only
  // for the accounts meta-comments-scopes.ts allows.
  //
  // business_management is NOT here by default, and that is the point. It is
  // genuinely required for pages owned by a Business portfolio — without it
  // /me/accounts returns 0 of them — but asking for it flips Meta into Business
  // Login (`is_business_login=1` comes back on the dialog), which adds a
  // portfolio-selection wizard in front of every user, including the ones who
  // just have a personal page and no portfolio at all, and a connect can be
  // abandoned there before facebook/callback is ever reached. So:
  // facebook/callback was not reached:
  // connect attempts, no returns. So: ask for the plain page scopes
  // first, and let `no_facebook_pages` escalate to business access for the
  // users who actually need it (see the callback).
  const scope = facebookConnectScopes({ businessAccess, userId }).join(',');

  // No `auth_type`. It used to be pinned to `reauthenticate`, which forces a
  // password re-entry on every attempt even for a user already logged into
  // Facebook — a hard stop on mobile, where the password is in a manager the
  // in-app browser cannot reach. `rerequest` on the reconnect path is the
  // documented way to re-ask for permissions the user previously declined, and
  // costs no password prompt.
  //
  // The exception is an explicit account switch, where showing the login screen
  // is the point: without it Facebook hands back whoever is logged in.
  const authType = switchAccount
    ? forceLoginParams('facebook').auth_type
    : reauthenticate ? 'rerequest' : null;
  const authUrl = `https://www.facebook.com/v22.0/dialog/oauth?` +
    `response_type=code&` +
    `client_id=${clientId}&` +
    `redirect_uri=${encodeURIComponent(redirectUri)}&` +
    `state=${state}&` +
    `scope=${encodeURIComponent(scope)}` +
    (authType ? `&auth_type=${authType}` : '');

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
    // A retry from the no-Pages panel. Allowlisted: the value lands in an
    // event property and nothing else may put arbitrary text there.
    recovery: autoBusiness
      ? FACEBOOK_AUTO_BUSINESS
      : searchParams.get('recovery') === FACEBOOK_PAGE_RECOVERY ? FACEBOOK_PAGE_RECOVERY : undefined,
  });

  return markConnectOrigin(NextResponse.redirect(authUrl), connectOriginFor(surface, searchParams));
}

