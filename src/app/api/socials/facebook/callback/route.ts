import { randomUUID } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { connectActorId } from '@/lib/client-links/actor';
import { readConnectStateOwner, verifyConnectState } from '@/lib/socials/oauth-state';
import { respondToBadConnectState } from '@/lib/socials/bad-connect-state';
import { oncePerCode } from '@/lib/socials/callback-once';
import { reportServerError } from '@/lib/server-error-reporting';
import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import { checkSocialAccountLimit, isSocialAccountLimitReached } from '@/lib/quota-helpers';
import { storeSocialProfileImage } from '@/lib/storage-admin';
import { resolveReauthTargetDoc } from '@/lib/socials/reauth-target';
import {
  captureSocialConnected,
  captureSocialConnectFailed,
  captureSocialConnectStarted,
  redirectWithConnectFailure,
  reportSocialCallbackError,
} from '@/lib/social-connect-analytics';
import { nameWorkspaceAfterAccount } from '@/lib/workspace-naming';
import {
  isBillableAccount,
  newAccountBillingFields,
  parkedAccountBillingFields,
  reconnectedAccountBillingFields,
  pendingAccountBillingFields,
} from '@/lib/socials/account-billing';
import { includedSlotsLeft, resolveSelectionBilling } from '@/lib/socials/provision-over-allowance';
import { classifyAccountLimitError } from '@/lib/socials/account-limit-outcome';
import { respondToTokenExchangeFailure } from '@/lib/socials/token-exchange-failure';
import { respondToProviderError } from '@/lib/socials/provider-error';
import { FACEBOOK_AUTO_CONTINUE, FACEBOOK_PAGE_RECOVERY } from '@/lib/socials/facebook-page-recovery';
import { rememberFacebookNoPages } from '@/lib/socials/facebook-no-pages';
import {
  FACEBOOK_NO_NEW_PAGE,
  FACEBOOK_PAGES_LOST,
  addedNoNewFacebookPage,
  facebookCallbackLogLine,
  readFacebookPermissions,
  withLostPages,
} from '@/lib/socials/facebook-callback-pages';
import { markFacebookPagesLostByGrant } from '@/lib/socials/facebook-lost-pages';
import { markConnectAttemptsAtPicker } from '@/lib/socials/connect-attempts';
import { workspaceBillingOwner } from '@/lib/workspace-access';
import { facebookDialogUrl, type FacebookConnectClaims } from '@/lib/socials/facebook-connect-dialog';
import { CONNECT_ORIGIN_COOKIE, markConnectOrigin } from '@/lib/socials/connect-origin';
import { connectDeviceFromRequest } from '@/lib/socials/connect-device';
import {
  FACEBOOK_PLAIN_LOGIN_TYPE,
  FACEBOOK_UNIFIED_LOGIN_TYPE,
  type FacebookLoginType,
} from '@/lib/socials/facebook-login-variant';

const adminDb = getAdminDb();

/** What the connect route signed, read loosely: a state minted before a field existed lacks it. */
type FacebookCallbackState = Partial<Omit<FacebookConnectClaims, 'workspaceId' | 'userId'>> & {
  workspaceId: string;
  userId: string;
};

const SURFACES = ['web', 'mcp', 'client_link'] as const;

/**
 * Which arm of the split a callback belongs to, read from the signed state
 * even when it is expired or the provider sent an error (attribution only,
 * grants nothing). Every `social_connect_failed` then carries `login_type`:
 * before #3255 a decline, an invalid scope, an expired state and the catch-all
 * went out without it, so the unified-vs-native split could only be read by
 * joining each failure back to its start. A state minted before the split, or
 * one we cannot read, was Facebook Login.
 */
function loginTypeOfState(state: string | null | undefined): FacebookLoginType {
  return readConnectStateOwner(state)?.loginType === 'unified' ? 'unified' : 'facebook';
}

/**
 * The plain grant found no Pages: send the user straight back to Meta's
 * dialog with business access, as the second leg of the same connect.
 *
 * The state carries every field the first leg signed, so the second callback
 * writes for the same workspace, actor, client link, onboarding and reconnect
 * target, and `autoContinued` makes this happen once per flow. No `auth_type`
 * beyond the reconnect's `rerequest`: `reauthenticate` would put a password
 * prompt in front of someone Meta just logged in (see the connect route). The
 * origin cookie is renewed, so a connect that started in an AI's chat still
 * ends on the "go back to your AI" screen.
 *
 * Not a failure. It counts as the second leg's `social_connect_started`
 * (`from_recovery: facebook_auto_continue`, `business_access: true`, the
 * first leg's `connect_flow_id`), never as `social_connect_failed`.
 *
 * Null when no dialog can be minted; the caller then shows today's panel.
 */
async function continueWithBusinessAccess(
  request: NextRequest,
  stateData: FacebookCallbackState
): Promise<NextResponse | null> {
  const fromChat = request.cookies.get(CONNECT_ORIGIN_COOKIE)?.value === 'mcp';
  const surface = SURFACES.find((s) => s === stateData.surface)
    ?? (typeof stateData.clientLinkId === 'string' ? 'client_link' : fromChat ? 'mcp' : 'web');
  const flowId = typeof stateData.flowId === 'string' && stateData.flowId ? stateData.flowId : randomUUID();
  const reauthAccountId = stateData.reauthAccountId || null;
  const url = facebookDialogUrl(
    {
      clientLinkId: typeof stateData.clientLinkId === 'string' ? stateData.clientLinkId : undefined,
      workspaceId: stateData.workspaceId,
      userId: stateData.userId,
      onboarding: !!stateData.onboarding,
      reauthAccountId,
      businessAccess: true,
      surface,
      flowId,
      autoContinued: true,
    },
    { authType: reauthAccountId ? 'rerequest' : null }
  );
  if (!url) return null;

  // Kept for the user who abandons the second leg: their next Connect starts
  // with business access rather than the plain grant that found nothing.
  await rememberFacebookNoPages(stateData.userId);
  await captureSocialConnectStarted({
    userId: stateData.userId,
    workspaceId: stateData.workspaceId,
    platform: 'facebook',
    isReconnect: !!reauthAccountId,
    surface,
    businessAccess: true,
    recovery: FACEBOOK_AUTO_CONTINUE,
    flowId,
    // Only Facebook Login escalates; its split source carries over.
    loginType: 'facebook',
    loginVariantSource: stateData.loginVariantSource,
    // The same browser as the first leg; its link's `client` comes from the
    // attempt this one supersedes.
    device: connectDeviceFromRequest(request),
    continuesAttempt: true,
  });
  return markConnectOrigin(NextResponse.redirect(url), fromChat || surface === 'mcp' ? 'mcp' : 'web');
}

export const GET = oncePerCode('facebook', handleCallback);

async function handleCallback(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const code = searchParams.get('code');
  const state = searchParams.get('state');
  // Facebook can return errors in different formats:
  // 1. error, error_reason, error_description (standard OAuth)
  // 2. error_code, error_message (Facebook-specific)
  const error = searchParams.get('error');
  const errorCode = searchParams.get('error_code');
  const errorMessage = searchParams.get('error_message');
  const errorReason = searchParams.get('error_reason');
  const errorDescription = searchParams.get('error_description');

  // Check if we have an authorization code - if yes, proceed despite warnings
  // Facebook may return error_code=100 for invalid scopes but still provide a code
  // The message says "Users of your app will ignore these permissions if present"
  if (code && state) {
    // We have a code, proceed with OAuth flow even if there's an error_code
    // Log the warning but continue
    if (errorCode || error) {
      const fbError = error || errorCode;
      const fbErrorMessage = errorMessage || errorDescription || '';
      
      console.warn('Facebook OAuth warning (proceeding anyway):', {
        error: fbError,
        errorCode,
        errorMessage: fbErrorMessage,
        errorReason,
        errorDescription,
        note: 'Proceeding with OAuth flow despite warning - users will ignore invalid permissions'
      });
    }
    // Continue to the OAuth flow below
  } else if (error || errorCode) {
    // No code provided, but check if this is the pages_read_engagement warning
    // If scope is disabled in app but Facebook still complains, try to proceed anyway
    const fbError = error || errorCode;
    const fbErrorMessage = errorMessage || errorDescription || '';
    const isPagesReadEngagementError = fbErrorMessage?.toLowerCase().includes('pages_read_engagement') || 
                                       fbError === '100';
    
    if (isPagesReadEngagementError && state) {
      // This is the pages_read_engagement error - scope is disabled in app but Facebook still complains
      // Try to extract workspaceId and show a more helpful message
      let workspaceId = '';
      let isOnboarding = false;
      let stateUserId: string | undefined;
      try {
        if (state) {
          const decoded = verifyConnectState<{ workspaceId?: string; onboarding?: boolean; userId?: string }>(state);
          workspaceId = decoded?.workspaceId || '';
          isOnboarding = decoded?.onboarding || false;
          stateUserId = decoded?.userId || undefined;
        }
      } catch (err) {
        // error-reporting: log-only — the state blob is only read to pick a nicer
        // redirect; the error redirect below works without it
        console.error('Failed to decode state in error handler:', err);
      }

      console.warn('Facebook OAuth: pages_read_engagement scope error (scope is disabled in app):', {
        errorCode: fbError,
        errorMessage: fbErrorMessage,
        note: 'Scope is disabled in app configuration, but Facebook is still blocking. This may be due to app use case configuration.',
        suggestion: 'Consider using separate Facebook apps for Facebook, Instagram, and Threads'
      });
      
      // Redirect with a more specific error that suggests the workaround
      const redirectUrl = isOnboarding
        ? `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=facebook_invalid_scope`
        : workspaceId
          ? `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=facebook_invalid_scope`
          : `${process.env.APP_URL}/home?error=facebook_invalid_scope`;

      return redirectWithConnectFailure({
        userId: stateUserId,
        workspaceId: workspaceId || undefined,
        platform: 'facebook',
        reason: 'facebook_invalid_scope',
        redirectUrl,
        loginType: loginTypeOfState(state),
      });
    }
    
    // Other errors: a decline, or Meta refusing the request.
    console.error('Facebook OAuth error:', {
      error: fbError,
      errorCode,
      errorMessage: fbErrorMessage,
      errorReason,
      errorDescription,
    });

    return respondToProviderError({
      platform: 'facebook',
      state,
      error: fbError,
      errorReason,
      failureCode: fbErrorMessage?.toLowerCase().includes('invalid scope')
        ? 'facebook_invalid_scope'
        : 'facebook_auth_failed',
      loginType: loginTypeOfState(state),
    });
  }

  if (!code || !state) {
    return NextResponse.redirect(
      `${process.env.APP_URL}/home?error=facebook_auth_failed`
    );
  }

  try {
    // Signed state we minted in /connect; forged or expired is refused here.
    const stateData = verifyConnectState<FacebookCallbackState>(state);
    if (!stateData || !stateData.workspaceId || !stateData.userId) {
      return respondToBadConnectState('facebook', state, loginTypeOfState(state));
    }
    const { workspaceId } = stateData;
    // Which arm of the split (`facebook-login-variant.ts`). A state minted
    // before the split has none, and was today's Facebook Login.
    const loginType: FacebookLoginType = stateData.loginType === 'unified' ? 'unified' : 'facebook';
    const unified = loginType === 'unified';
    // A client link's connect is `client:<linkId>`; the state's userId is then the owner.
    const actorId = connectActorId(stateData);
    // Members are free: the workspace owner pays for every account, so billing,
    // the allowance and the duplicate checks below all run as the owner. The
    // signed-in member who connected it is `connectedBy`.
    const userId = await workspaceBillingOwner(workspaceId, actorId);

    const clientId = process.env.FACEBOOK_CLIENT_ID;
    const clientSecret = process.env.FACEBOOK_CLIENT_SECRET;
    const redirectUri = `${process.env.APP_URL}/api/socials/facebook/callback`;

    if (!clientId || !clientSecret) {
      throw new Error('Facebook credentials not configured');
    }

    // Exchange authorization code for access token
    const tokenResponse = await fetch('https://graph.facebook.com/v21.0/oauth/access_token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        code: code,
      }),
    });

    if (!tokenResponse.ok) {
      return respondToTokenExchangeFailure({
        status: tokenResponse.status,
        body: await tokenResponse.text(),
        platform: 'facebook',
        userId,
        actorId,
        workspaceId,
        loginType,
      });
    }

    const tokenData = await tokenResponse.json();
    const { access_token, expires_in } = tokenData;

    if (!access_token) {
      throw new Error('No access token received');
    }

    // Get app-scoped user ID for data deletion matching
    // Meta sends this ID in deletion requests
    let appScopedUserId: string | null = null;
    // Under Unified Login `/me` is the business's system user, not the person,
    // so it can never match a deletion request; the Instagram Unified callback
    // stores none either.
    if (!unified) {
      try {
        const meResponse = await fetch(
          `https://graph.facebook.com/v21.0/me?fields=id&access_token=${access_token}`
        );
        if (meResponse.ok) {
          const meData = await meResponse.json();
          appScopedUserId = meData.id;
          console.log(`Facebook app-scoped user ID: ${appScopedUserId}`);
        }
      } catch (error) {
        // error-reporting: log-only — optional profile enrichment; the connection
        // completes without it
        console.warn('Failed to fetch Facebook app-scoped user ID:', error);
        // Continue without it - deletion matching will fall back to accountId
      }
    }

    // Exchange short-lived token for long-lived token (60 days)
    // Facebook provides long-lived tokens that last 60 days
    // Reference: https://developers.facebook.com/docs/facebook-login/guides/access-tokens/get-long-lived
    let longLivedToken = access_token;
    // Short-lived until the exchange below succeeds. The default is ONE HOUR,
    // not sixty days: if Facebook omits `expires_in` and the exchange then
    // fails, a 60-day default records a token that dies this afternoon as
    // healthy for two months, so nothing reconnects the account and every
    // scheduled post fails silently until someone notices.
    const SHORT_LIVED_FALLBACK_SECONDS = 60 * 60;
    let longLivedExpiresIn = expires_in || SHORT_LIVED_FALLBACK_SECONDS;
    // Whether the exchange below actually happened. It decides the page token's
    // life, so it cannot be inferred later from the token string alone.
    let exchangedForLongLived = false;

    // A system-user token from Unified Login never expires (the configuration
    // says so, and the probe on 2026-11-09 read `expires_at: 0` on it and on
    // every Page token derived from it). There is nothing to exchange, and the
    // Page tokens get the tracking year below.
    if (!unified) {
      try {
        const longLivedTokenResponse = await fetch(
          `https://graph.facebook.com/v21.0/oauth/access_token?grant_type=fb_exchange_token&client_id=${clientId}&client_secret=${clientSecret}&fb_exchange_token=${access_token}`,
          {
            method: 'GET',
          }
        );

        if (longLivedTokenResponse.ok) {
          const longLivedTokenData = await longLivedTokenResponse.json();
          if (longLivedTokenData.access_token) {
            longLivedToken = longLivedTokenData.access_token;
            longLivedExpiresIn = longLivedTokenData.expires_in || 5184000; // 60 days
            exchangedForLongLived = true;
            console.log(`Successfully exchanged for long-lived Facebook token, expires in ${longLivedExpiresIn} seconds (${(longLivedExpiresIn / 86400).toFixed(1)} days)`);
          }
        } else {
          const errorText = await longLivedTokenResponse.text();
          console.warn(`Failed to exchange for long-lived Facebook token (${longLivedTokenResponse.status}): ${errorText}. Using short-lived token.`);
        }
      } catch (error) {
        // Reported. This is not "profile enrichment", which is what the previous
        // comment called it — it is the exchange that turns a ~1h token into a
        // 60-day one. When it fails the account still connects, so the user sees
        // success, and then publishing breaks within the hour.
        await reportServerError(error, 'socials.facebook.long_lived_token_exchange');
      }
    }

    // Get user's pages (for business accounts), using the LONG-LIVED user token.
    //
    // A page access token inherits the lifetime of the user token it was
    // derived from: fetch `/me/accounts` with the short-lived token and every
    // page token comes back short-lived, roughly one hour. This ran before the
    // exchange above, so that is what was stored — and stored against
    // `expiresAt`, which is computed from the LONG-LIVED user token and says
    // sixty days. Facebook has no refresh path, so nothing corrected it and
    // nothing flagged it: the connection reported healthy for two months while
    // its page token had been dead since the hour it was created.
    //
    // Reference: https://developers.facebook.com/docs/facebook-login/guides/access-tokens/#pagetokens
    // Request picture field with width/height to get high-quality page logo
    const pagesResponse = await fetch(
      `https://graph.facebook.com/v21.0/me/accounts?fields=id,name,access_token,picture.width(500).height(500){url}&access_token=${longLivedToken}`
    );

    let pages = [];
    if (pagesResponse.ok) {
      const pagesData = await pagesResponse.json();
      pages = pagesData.data || [];
    } else {
      const errorData = await pagesResponse.text();
      console.error('Failed to fetch Facebook pages:', errorData);
      throw new Error('Failed to fetch Facebook pages. Please ensure you have pages to manage.');
    }

    // One log line per callback with what Meta handed back: how many Pages,
    // their ids, and which permissions the grant holds (`facebook-callback-pages.ts`).
    // A connect that came back with the same Pages as before is then readable
    // from the logs.
    const pageIds: string[] = pages.map((page: { id: string | number }) => String(page.id));
    const permissions = await readFacebookPermissions(longLivedToken);
    const logCallbackPages = (newPageIds: string[] | null) =>
      console.log(
        '[facebook] callback pages',
        facebookCallbackLogLine({
          flowId: stateData.flowId,
          loginType,
          businessAccess: !!stateData.businessAccess,
          isReconnect: !!stateData.reauthAccountId,
          pageIds,
          newPageIds,
          permissions,
        })
      );

    // What we store is the life of the PAGE token, which is what gets used to
    // publish — not the user token's sixty days.
    //
    // A page access token derived from a long-lived user token does not expire
    // at all (https://developers.facebook.com/docs/facebook-login/guides/access-tokens/#pagetokens).
    // Recording the user token's 60 days against it meant `checkAccountHealth`
    // marked the connection `expired` on day 60 and `tokenCanPublish` refused
    // to publish, forcing a reconnection on a credential that still worked. We
    // were the only thing making Facebook a 60-day platform.
    //
    // A year is a tracking value, the same device X and YouTube use for tokens
    // that do not expire: it keeps `expiresAt` populated, which
    // `checkAccountHealth` requires, while the nightly API probe is what
    // actually detects a page token revoked, unpermissioned, or invalidated by
    // a password change.
    //
    // Conditional on the exchange having SUCCEEDED. If it failed we are holding
    // a short-lived user token, the page tokens minted from it die within the
    // hour, and claiming a year would be the bug this replaces, in reverse and
    // twelve times worse.
    const PAGE_TOKEN_TRACKING_SECONDS = 365 * 24 * 60 * 60;
    const pageTokenLifeSeconds = exchangedForLongLived || unified
      ? PAGE_TOKEN_TRACKING_SECONDS
      : longLivedExpiresIn;
    const expiresAt = Timestamp.fromDate(
      new Date(Date.now() + pageTokenLifeSeconds * 1000),
    );

    // The /me/accounts endpoint returns ONLY the pages the user selected during Facebook's OAuth flow
    // Facebook handles page selection in their OAuth screen, so we save all returned pages directly
    const isOnboarding = stateData.onboarding || false;
    
    // No pages came back. Two different situations wear the same shape here:
    //
    //   - We asked for the plain page scopes (the default) and this user's page
    //     is owned by a Business portfolio, so /me/accounts cannot see it. The
    //     fix is to ask again WITH `business_management`, so we do, straight
    //     away: the user goes back to Meta's dialog instead of to an error.
    //     People who got this far on the plain grant used to get an error, while asking with
    // business access connects.
    //     People whose personal Page the plain grant finds never
    //     reach this branch, so their flow is unchanged.
    //   - We already asked with business access and still got nothing. This
    //     user genuinely has no page, and another round would be a loop: they
    //     get the Page-recovery panel. `autoContinued` holds the line even if a
    //     later change sent the second leg without business access.
    if (pages.length === 0) {
      logCallbackPages(null);
      // Unified Login already is business login, with the portfolio picker and
      // every Page it holds: a second leg would only repeat it.
      if (!unified && !stateData.businessAccess && !stateData.autoContinued) {
        const continued = await continueWithBusinessAccess(request, stateData);
        if (continued) return continued;
      }
      // Every Page unticked on a repeat connect: the ones connected before are cut off.
      const lostPages = await markFacebookPagesLostByGrant({
        workspaceId,
        ownerId: userId,
        grantedPageIds: [],
        reauthAccountId: stateData.reauthAccountId,
      });
      // Reached normally only with business access. The retry code is the
      // fallback for a dialog we could not mint (no client id or state secret).
      const errorCode = stateData.businessAccess || unified
        ? 'no_facebook_pages'
        : 'no_facebook_pages_retry_business';
      // The next connect asks for business access whichever button starts it.
      if (!stateData.businessAccess && !unified) await rememberFacebookNoPages(stateData.userId);
      return redirectWithConnectFailure({
        userId,
        workspaceId,
        platform: 'facebook',
        reason: errorCode,
        // Connections answers both codes with the Page-recovery panel, not a
        // toast. A product event either way: nothing in our code to change.
        recoveryShown: FACEBOOK_PAGE_RECOVERY,
        redirectUrl: withLostPages(
          `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=${errorCode}`,
          lostPages
        ),
        loginType,
      });
    }

    // Pages connected before that this grant cut off: a Page left unticked in
    // Meta's picker loses its token the moment the dialog ends. Marked here,
    // before any way out below (limit, picker, checkout), because the loss does
    // not depend on what we do with the new Pages; every landing names them.
    const lostPages = await markFacebookPagesLostByGrant({
      workspaceId,
      ownerId: userId,
      grantedPageIds: pageIds,
      reauthAccountId: stateData.reauthAccountId,
    });

    // Check account limit before saving
    const existingFacebookAccounts = await adminDb.collection('social_accounts')
      .where('workspaceId', '==', workspaceId)
      .where('ownerId', '==', userId)
      .where('platform', '==', 'facebook')
      .get();

    // Pages already PAID FOR, by the same predicate `countBillableAccounts`
    // applies — not `isActive`, which the two disagreed about. A page whose
    // token died is still billable and reconnects free; a page that was given
    // back is not, and comes back as a purchase.
    const paidAccountIds = new Set(
      existingFacebookAccounts.docs
        .filter(doc => isBillableAccount(doc.data()))
        .map(doc => String(doc.data().accountId))
    );
    const newPageIds = pageIds.filter((id) => !paidAccountIds.has(id));
    const newPagesCount = newPageIds.length;
    logCallbackPages(newPageIds);
    // Every Page Meta returned is one this workspace already has: the Page the
    // person came to add was not shared (not ticked in Meta's list, or one
    // their profile cannot grant). Saved as usual, then explained on
    // Connections instead of a "connected" toast.
    const noNewPage = addedNoNewFacebookPage({
      pageIds,
      alreadyConnectedIds: paidAccountIds,
      isReconnect: !!stateData.reauthAccountId,
    });

    // Set when the batch crosses the allowance. NOT resolved here: unlike every
    // other platform, this callback has no account payload yet — each page's
    // fields are built inside the save loop below, which downloads and stores
    // the profile image first. An earlier version parked a single
    // `{ accountType: 'page' }` stub instead, which wrote an account with no
    // name, no id and no tokens: it crashed the connections table on
    // `getIcon(account.accountName)`, could never publish, and once a card was
    // on file was created billable and charged for.
    let pendingPayment = false;

    if (newPagesCount > 0) {
      try {
        await checkSocialAccountLimit(userId, newPagesCount, 'facebook', actorId);
      } catch (error) {
        // error-reporting: log-only — the two branches that do not rethrow are
        // product outcomes, not defects: a refusal answered with a stable code
        // the UI translates, and a purchase parked for checkout. Each emits its
        // own event. Only an unclassifiable failure rethrows, to the outer
        // handler that reports it.
        const outcome = classifyAccountLimitError(error);
        // Per-account billing: a batch of pages is a purchase, not a refusal.
        // Every page Facebook returned was chosen by the user on Facebook's own
        // consent screen. The free slots take the first of them; the rest are
        // parked and resolved together below — the user is never charged for
        // a page they did not confirm.
        if (outcome.kind === 'payment_required') {
          pendingPayment = true;
        }
        // Room for some of the batch, not all of it. Refusing every Page here
        // shut out people with a free slot (even right after paying for Pro), so the picker
        // gets the batch instead and the user
        // chooses which Pages fill the slots.
        if (
          outcome.kind === 'refused' &&
          isSocialAccountLimitReached(error) &&
          error.available > 0 &&
          !stateData.reauthAccountId
        ) {
          const sessionId = `facebook_${Date.now()}_${randomUUID().slice(0, 8)}`;
          const accounts = await Promise.all(
            pages.map(async (page: { id: string | number; name: string; access_token: string; picture?: { data?: { url?: string }; url?: string } }) => ({
              id: String(page.id),
              name: page.name,
              handle: page.name,
              type: 'page' as const,
              accessToken: page.access_token,
              profileImageUrl: await storeSocialProfileImage(
                page.picture?.data?.url || page.picture?.url || null,
                workspaceId,
                'facebook',
                String(page.id)
              ),
            }))
          );
          await adminDb.collection('oauth_sessions').doc(sessionId).set({
            platform: 'facebook',
            userId,
            actorId,
            workspaceId,
            accessToken: longLivedToken,
            expiresAt,
            accounts,
            appScopedUserId,
            loginType: unified ? FACEBOOK_UNIFIED_LOGIN_TYPE : FACEBOOK_PLAIN_LOGIN_TYPE,
            // How many of these the plan still takes; the picker ticks that many.
            slotsLeft: error.available,
            onboarding: isOnboarding,
            createdAt: Timestamp.now(),
            expiresAtTimestamp: Timestamp.fromDate(new Date(Date.now() + 10 * 60 * 1000)),
          });
          await markConnectAttemptsAtPicker({ userId, platform: 'facebook' });
          return NextResponse.redirect(
            withLostPages(
              `${process.env.APP_URL}/workspace/${workspaceId}/connections?select=facebook&sessionId=${sessionId}`,
              lostPages
            )
          );
        }
        if (outcome.kind === 'refused' && isSocialAccountLimitReached(error)) {
          await captureSocialConnectFailed({
            userId,
            workspaceId,
            platform: 'facebook',
            reason: 'account_limit_reached',
            loginType,
          });
          // The code, not the prose. `SocialsTab` translates it; see the
          // connection-failure work in the same directory.
          return NextResponse.redirect(
            withLostPages(`${process.env.APP_URL}/workspace/${workspaceId}/connections?error=${error.code}`, lostPages)
          );
        }
        // The check itself failed. Bubble to the outer handler, which reports it
        // and redirects — failing closed is right when we cannot prove there is
        // room.
        if (outcome.kind === 'unknown') {
          throw error;
        }
      }
    }

    // Pages the allowance still covers go live now; only the rest are parked.
    // Read once, before the loop, because the loop's own writes would move it.
    let freeSlots = pendingPayment ? await includedSlotsLeft(userId) : 0;

    // Re-auth target: when reconnecting a specific page, update that exact doc
    // even if Facebook returns a different page id (so posts don't orphan).
    const reauthTarget = await resolveReauthTargetDoc(adminDb, {
      reauthAccountId: stateData.reauthAccountId,
      workspaceId,
      userId,
      platform: 'facebook',
    });
    let reauthConsumed = false;
    const pendingAccountIds: string[] = [];

    // Save all selected pages directly to Firestore
    for (const page of pages) {
      const pageId = String(page.id);
      const pageName = page.name;
      const pageAccessToken = page.access_token;
      const originalProfileImage = page.picture?.data?.url || page.picture?.url || null;

      // Download and store the profile image in Firebase Storage
      // This prevents 403 errors when the original CDN URL expires
      const pageProfileImage = await storeSocialProfileImage(
        originalProfileImage,
        workspaceId,
        'facebook',
        pageId
      );

      // Check if page already exists
      const existingPageQuery = await adminDb.collection('social_accounts')
        .where('workspaceId', '==', workspaceId)
        .where('ownerId', '==', userId)
        .where('platform', '==', 'facebook')
        .where('accountId', '==', pageId)
        .limit(1)
        .get();

      const accountData = {
        accountId: pageId, // re-normalize stored id to current value (matters on reauth)
        accountName: pageName,
        accountHandle: pageName,
        accountType: 'page',
        profileImageUrl: pageProfileImage,
        isActive: true,
        lastSyncAt: Timestamp.now(),
        accessToken: pageAccessToken,
        expiresAt,
        tokenHealthStatus: 'healthy',
        mainAccessToken: longLivedToken,
        appScopedUserId: appScopedUserId,
        // Which flow minted these tokens, so a reconnect takes the same one
        // (`facebook-login-variant.ts`).
        loginType: unified ? FACEBOOK_UNIFIED_LOGIN_TYPE : FACEBOOK_PLAIN_LOGIN_TYPE,
      };

      // Pick the doc to update: exact id match, else the reauth target (once,
      // matched by accountType so we don't grab the wrong page).
      let updateDocId: string | null = null;
      if (!existingPageQuery.empty) {
        updateDocId = existingPageQuery.docs[0].id;
      } else if (reauthTarget && !reauthConsumed && reauthTarget.accountType === 'page') {
        updateDocId = reauthTarget.id;
        reauthConsumed = true;
      }

      // Is this page an addition, or a reconnect of one already paid for?
      // Exactly the question the limit check above asked, asked the same way.
      // The update branch used to ignore `pendingPayment` entirely, so a
      // dormant page document was charged for and activated anyway.
      let parking = pendingPayment && !paidAccountIds.has(String(page.id));
      if (parking && freeSlots > 0) {
        freeSlots -= 1;
        parking = false;
      }

      if (updateDocId) {
        // Update existing page
        await adminDb.collection('social_accounts').doc(updateDocId).update({
          ...accountData,
          connectedAt: Timestamp.now(),
          ...(parking ? parkedAccountBillingFields() : reconnectedAccountBillingFields()),
        });
        if (parking) {
          pendingAccountIds.push(updateDocId);
        }
      } else {
        // Create new page. When the batch crossed the allowance it is parked
        // inert with its real identity and tokens intact, so paying activates a
        // usable account rather than a placeholder.
        const created = await adminDb.collection('social_accounts').add({
          workspaceId,
          ownerId: userId,
          connectedBy: actorId,
          platform: 'facebook',
          ...accountData,
          connectedAt: Timestamp.now(),
          ...(parking ? pendingAccountBillingFields() : newAccountBillingFields()),
        });
        if (parking) {
          pendingAccountIds.push(created.id);
        }
      }
    }

    // Update workspace settings to mark Facebook as connected
    await adminDb.collection('workspaces').doc(workspaceId).update({
      'settings.socialMediaConnections.facebook': true,
      connectionsModifiedAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });

    // Redirect directly to success page (no selection page needed)
    await captureSocialConnected({
      userId,
      workspaceId,
      platform: 'facebook',
      isReconnect: !!stateData.reauthAccountId,
      via: 'oauth_callback',
      loginType,
      accountCount: pageIds.length,
      // The loss comes first: it stops posts that worked a minute ago.
      ...(lostPages.length > 0
        ? { connectedNote: FACEBOOK_PAGES_LOST }
        : noNewPage
          ? { connectedNote: FACEBOOK_NO_NEW_PAGE }
          : {}),
    })
    await nameWorkspaceAfterAccount(workspaceId);

    // The batch is a purchase. Either a card is already on file and the pages
    // activate silently with the quantity adjusted, or this hands back a
    // checkout that activates them on payment.
    if (pendingAccountIds.length > 0) {
      const connections = `${process.env.APP_URL}/workspace/${workspaceId}/connections`;
      const billing = await resolveSelectionBilling({
        userId,
        workspaceId,
        platform: 'facebook',
        pendingAccountIds,
        trigger: 'account_select',
        deferCheckout: true,
      });

      if (billing.outcome === 'paywall') {
        const params = new URLSearchParams({ paywall: pendingAccountIds[0], platform: 'facebook' });
        return NextResponse.redirect(withLostPages(`${connections}?${params.toString()}`, lostPages));
      }
      if (billing.outcome === 'checkout') {
        return NextResponse.redirect(billing.url);
      }
      if (billing.outcome === 'failed') {
        return NextResponse.redirect(withLostPages(`${connections}?error=account_billing_unavailable`, lostPages));
      }
      return NextResponse.redirect(withLostPages(`${connections}?success=account_added_to_subscription`, lostPages));
    }

    // Nothing was added, so not the "connected" toast (nor onboarding's next
    // page): Connections explains why the Page did not come and what to do.
    if (noNewPage) {
      return NextResponse.redirect(
        withLostPages(
          `${process.env.APP_URL}/workspace/${workspaceId}/connections?notice=${FACEBOOK_NO_NEW_PAGE}`,
          lostPages
        )
      );
    }

    // Lost Pages are explained on Connections, so onboarding stops there too.
    const redirectUrl = isOnboarding && lostPages.length === 0
      ? `${process.env.APP_URL}/workspace/${workspaceId}/analytics?success=facebook_connected`
      : `${process.env.APP_URL}/workspace/${workspaceId}/connections?success=facebook_connected`;
    return NextResponse.redirect(withLostPages(redirectUrl, lostPages));
  } catch (error) {
    console.error('Error in Facebook OAuth callback:', error);
    await reportSocialCallbackError({ error: error, platform: 'facebook', stage: 'callback' });
    // One decode, not the two identical ones this used to run back to back.
    let workspaceId = '';
    let isOnboarding = false;
    let stateUserId: string | undefined;
    try {
      if (state) {
        const decoded = verifyConnectState<{ workspaceId?: string; onboarding?: boolean; userId?: string }>(state);
        workspaceId = decoded?.workspaceId || '';
        isOnboarding = decoded?.onboarding || false;
        stateUserId = decoded?.userId || undefined;
      }
    } catch (err) {
      // error-reporting: log-only — the state blob is only read to pick a nicer
      // redirect; the error redirect below works without it
      console.error('Failed to decode state in error handler:', err);
    }
    
    const redirectUrl = isOnboarding
      ? `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=connection_failed`
      : workspaceId 
        ? `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=connection_failed`
        : `${process.env.APP_URL}/home?error=connection_failed`;
    // Both tiers, deliberately: `reportSocialCallbackError` above files the
    // $exception with a stack because our code threw, and this counts the
    // outcome in the connect funnel alongside every other way it can fail.
    return redirectWithConnectFailure({
      userId: stateUserId,
      workspaceId: workspaceId || undefined,
      platform: 'facebook',
      reason: 'connection_failed',
      redirectUrl,
      loginType: loginTypeOfState(state),
    });
  }
}
