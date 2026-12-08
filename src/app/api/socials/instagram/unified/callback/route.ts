import { NextRequest, NextResponse } from 'next/server';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { connectActorId } from '@/lib/client-links/actor';
import { verifyConnectState } from '@/lib/socials/oauth-state';
import { respondToBadConnectState } from '@/lib/socials/bad-connect-state';
import { getAdminDb } from '@/lib/firebase-admin';
import { storeSocialProfileImage } from '@/lib/storage-admin';
import { reconnectWrongAccountUrl, resolveReauthTargetDoc } from '@/lib/socials/reauth-target';
import {
  captureSocialConnected,
  captureSocialConnectFailed,
  redirectWithConnectFailure,
  reportSocialCallbackError,
} from '@/lib/social-connect-analytics';
import { nameWorkspaceAfterAccount } from '@/lib/workspace-naming';
import { newAccountBillingFields, reconnectedAccountBillingFields } from '@/lib/socials/account-billing';
import { gateReconnect, provisionPaidAccount } from '@/lib/socials/provision-over-allowance';
import { accountLimitErrorCode, checkSocialAccountLimit, isAccountPaymentRequired } from '@/lib/quota-helpers';
import { respondToTokenExchangeFailure } from '@/lib/socials/token-exchange-failure';
import { respondToProviderError } from '@/lib/socials/provider-error';
import { isInstagramPersonalAccountError } from '@/lib/socials/instagram-errors';
import { workspaceBillingOwner } from '@/lib/workspace-access';
import { FACEBOOK_GRAPH_HOST, INSTAGRAM_UNIFIED_GRAPH_VERSION } from '@/lib/platforms/instagram/graph-host';
import {
  type ExistingInstagramDoc,
  INSTAGRAM_UNIFIED_CALLBACK_PATH,
  type UnifiedInstagramProfile,
  UnifiedGraphError,
  fetchUnifiedInstagramProfile,
  isSameInstagramAccount,
  listAssignedInstagramAccountsWithRetry,
  pickUnifiedTargetDoc,
  readUnifiedTokenGrant,
  selectUnifiedProfilesToConnect,
  unifiedAccountFields,
} from '@/lib/socials/instagram-unified-login';
import type { InstagramLoginType } from '@/lib/socials/instagram-login-type';
import { parkReturnedInstagramAccounts, withAddReturnedOffer } from '@/lib/socials/instagram-returned-accounts';

/** This callback's flow, on every connect event it sends (`login_type`). */
const LOGIN_TYPE: InstagramLoginType = 'unified';

/**
 * Unified Login's return leg (`instagram-unified-login.ts`): exchange the
 * code with the Meta app, list the IG accounts the person shared, and write
 * one `social_accounts` doc per account with `loginType: 'unified_login'`.
 *
 * An account already connected here (same IG user id, or an Instagram Login
 * doc with the same username) is UPDATED in place: token, login type, health.
 * Its doc id is what posts, schedules and metrics reference, so they carry
 * over. Reconnections are written before additions, so an addition that has
 * to go to checkout never costs an existing account its new token.
 */
export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const code = searchParams.get('code');
  const state = searchParams.get('state');
  const error = searchParams.get('error') || searchParams.get('error_code');

  if (error && !code) {
    const errorReason = searchParams.get('error_reason');
    const text = `${searchParams.get('error_description') ?? ''} ${searchParams.get('error_message') ?? ''}`.toLowerCase();
    return respondToProviderError({
      platform: 'instagram',
      loginType: LOGIN_TYPE,
      state,
      error,
      errorReason,
      failureCode:
        errorReason === 'insufficient_developer_role' || text.includes('insufficient developer role')
          ? 'instagram_insufficient_role'
          : 'instagram_auth_failed',
    });
  }

  if (!code || !state) {
    return NextResponse.redirect(`${process.env.APP_URL}/home?error=instagram_auth_failed`);
  }

  const adminDb = getAdminDb();
  try {
    const stateData = verifyConnectState<{
      workspaceId: string;
      userId: string;
      onboarding?: boolean;
      reauthAccountId?: string;
    }>(state);
    if (!stateData || !stateData.workspaceId || !stateData.userId) {
      return respondToBadConnectState('instagram', state);
    }
    const { workspaceId } = stateData;
    const actorId = connectActorId(stateData);
    // Billing and duplicates run as the workspace owner; the member is `connectedBy`.
    const userId = await workspaceBillingOwner(workspaceId, actorId);
    const connectionsUrl = `${process.env.APP_URL}/workspace/${workspaceId}/connections`;

    const clientId = process.env.FACEBOOK_CLIENT_ID;
    const clientSecret = process.env.FACEBOOK_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
      throw new Error('Facebook credentials not configured');
    }

    // The Meta app id and secret, not the Instagram app's (migration guide).
    const tokenResponse = await fetch(`${FACEBOOK_GRAPH_HOST}/${INSTAGRAM_UNIFIED_GRAPH_VERSION}/oauth/access_token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: `${process.env.APP_URL}${INSTAGRAM_UNIFIED_CALLBACK_PATH}`,
        code,
      }),
    });
    if (!tokenResponse.ok) {
      return respondToTokenExchangeFailure({
        status: tokenResponse.status,
        body: await tokenResponse.text(),
        platform: 'instagram',
        loginType: LOGIN_TYPE,
        userId,
        workspaceId,
      });
    }
    const { access_token: token } = (await tokenResponse.json()) as { access_token?: string };
    if (!token) throw new Error('No access token received');

    const grant = await readUnifiedTokenGrant(token, clientId, clientSecret);
    let sharedIds = await listAssignedInstagramAccountsWithRetry(token);
    if (sharedIds.length === 0 && grant.instagramIds.length > 0) {
      // Seen on dev 2026-11-06: right after the dialog's "Connecting your
      // account" step the system user's assignment list was still empty,
      // while the token's grant already named the account.
      console.warn(
        `[instagram unified] assigned_instagram_accounts empty; using ${grant.instagramIds.length} id(s) from the token grant`,
      );
      sharedIds = grant.instagramIds;
    }
    if (sharedIds.length === 0) {
      console.warn(`[instagram unified] no Instagram account on the token (scopes: ${(grant.scopes ?? []).join(',')})`);
      // The person unticked every account in Meta's picker, or has none on a
      // business portfolio. Theirs to choose again, not a defect.
      return redirectWithConnectFailure({
        userId: actorId,
        workspaceId,
        platform: 'instagram',
        loginType: LOGIN_TYPE,
        reason: 'instagram_no_accounts_shared',
        redirectUrl: `${connectionsUrl}?error=instagram_no_accounts_shared`,
      });
    }

    const profiles: UnifiedInstagramProfile[] = [];
    for (const id of sharedIds) {
      try {
        profiles.push(await fetchUnifiedInstagramProfile(token, id));
      } catch (profileError) {
        // A Personal account is the user's to switch in the Instagram app.
        if (profileError instanceof UnifiedGraphError && isInstagramPersonalAccountError(profileError.body)) {
          if (sharedIds.length === 1) {
            return redirectWithConnectFailure({
              userId: actorId,
              workspaceId,
              platform: 'instagram',
              loginType: LOGIN_TYPE,
              reason: 'instagram_personal_account',
              redirectUrl: `${connectionsUrl}?error=instagram_personal_account`,
            });
          }
          // error-reporting: log-only — one of several shared accounts is
          // Personal; the rest still connect
          console.warn(`[instagram unified] skipped a Personal account among ${sharedIds.length} shared`);
          continue;
        }
        throw profileError;
      }
    }
    if (profiles.length === 0) throw new Error('No readable Instagram account among those shared');

    // The owner's Instagram docs in every workspace: this one's are the
    // reconnect targets, the others tell a new pick from a leftover share.
    const ownerSnap = await adminDb
      .collection('social_accounts')
      .where('ownerId', '==', userId)
      .where('platform', '==', 'instagram')
      .get();
    const toExisting = (d: (typeof ownerSnap.docs)[number]): ExistingInstagramDoc => ({
      id: d.id,
      accountId: d.get('accountId'),
      accountHandle: d.get('accountHandle'),
      accountName: d.get('accountName'),
      isActive: d.get('isActive'),
      loginType: d.get('loginType'),
    });
    const existing = ownerSnap.docs.filter((d) => d.get('workspaceId') === workspaceId).map(toExisting);
    const elsewhere = ownerSnap.docs.filter((d) => d.get('workspaceId') !== workspaceId).map(toExisting);
    const reauthTarget = await resolveReauthTargetDoc(adminDb, {
      reauthAccountId: stateData.reauthAccountId,
      workspaceId,
      userId,
      platform: 'instagram',
    });

    // A reconnect of one account that Meta answered with others only (#3520):
    // the person is signed in to Facebook with access to different accounts,
    // or left the one being reconnected unticked. Writing what came back and
    // saying "connected" left that account broken while Connections said it
    // had worked, three times in a row for one person. So nothing is written,
    // and Connections names both sides and offers the login screen.
    if (reauthTarget && !profiles.some((p) => isSameInstagramAccount(reauthTarget, p))) {
      // Those not connected here may be what the person wanted (#158): kept
      // for Connections to offer "Add @B", never written onto the target.
      const addable = profiles.filter((p) => !existing.some((d) => isSameInstagramAccount(d, p)));
      const sessionId = await parkReturnedInstagramAccounts(adminDb, {
        workspaceId,
        userId,
        actorId,
        loginType: LOGIN_TYPE,
        accounts: addable.map((profile) => ({
          username: profile.username,
          profilePictureUrl: profile.profilePictureUrl ?? null,
          fields: { ...unifiedAccountFields({ workspaceId, profile, token, grant }), accountType: 'business' },
        })),
      });
      console.warn(
        `[instagram unified] reconnect of ${reauthTarget.id} came back with ${profiles.length} other account(s), ${addable.length} not connected here; nothing written`,
      );
      return redirectWithConnectFailure({
        userId: actorId,
        workspaceId,
        platform: 'instagram',
        loginType: LOGIN_TYPE,
        reason: 'reconnect_wrong_account',
        redirectUrl: withAddReturnedOffer(
          reconnectWrongAccountUrl({
            workspaceId,
            platform: 'instagram',
            target: reauthTarget,
            signedInAs: profiles.map((p) => p.username),
          }),
          sessionId,
          addable.map((p) => p.username),
        ),
      });
    }

    // The reconnect target is this workspace's even when another member's
    // `ownerId` keeps it out of `existing`, so its account is never dropped
    // as an earlier share from elsewhere.
    const here = reauthTarget && !existing.some((d) => d.id === reauthTarget.id) ? [...existing, reauthTarget] : existing;
    const { connect: chosen, skipped } = selectUnifiedProfilesToConnect(profiles, { here, elsewhere });
    if (skipped.length > 0) {
      // Meta returns earlier shares on every connect (#2960); leaving them out is intended.
      console.log(`[instagram unified] left out ${skipped.length} account(s) shared earlier and connected in other workspaces`);
    }

    // Plan every account first, then write reconnections before additions.
    const taken = new Set<string>();
    const plan = chosen.map((profile) => {
      const target = pickUnifiedTargetDoc(existing, profile, { reauthTarget, taken });
      if (target.docId) taken.add(target.docId);
      return { profile, ...target };
    });
    plan.sort((a, b) => Number(!a.docId) - Number(!b.docId));

    // Every account shared was already live here on Unified Login, unasked.
    let alreadyConnectedAs: string | null = null;
    let wrote = 0;

    for (const { profile, docId } of plan) {
      const storedProfileImageUrl = await storeSocialProfileImage(
        profile.profilePictureUrl ?? undefined,
        workspaceId,
        'instagram',
        profile.id,
      );
      const accountFields: Record<string, unknown> = {
        ...unifiedAccountFields({ workspaceId, profile, token, grant }),
        lastSyncAt: Timestamp.now(),
        ...(storedProfileImageUrl ? { profileImageUrl: storedProfileImageUrl } : {}),
      };

      if (docId) {
        const doc = existing.find((d) => d.id === docId);
        if (!stateData.reauthAccountId && doc?.isActive === true && doc.loginType === 'unified_login') {
          alreadyConnectedAs = profile.username;
        }
        const gated = await gateReconnect({
          userId,
          actorId,
          workspaceId,
          platform: 'instagram',
          loginType: LOGIN_TYPE,
          accountFields,
          existingAccountId: docId,
        });
        if (gated) return gated;
        await adminDb.collection('social_accounts').doc(docId).update({
          ...accountFields,
          // Instagram Login's grant names (`instagram_business_*`) must not
          // outlive the switch: the comments registry reads them.
          ...(grant.scopes ? {} : { grantedPermissions: FieldValue.delete() }),
          connectedAt: Timestamp.now(),
          ...reconnectedAccountBillingFields(),
        });
        wrote++;
        continue;
      }

      try {
        await checkSocialAccountLimit(userId, 1, 'instagram', actorId);
      } catch (limitError) {
        // error-reporting: log-only — billed or refused, each a product
        // outcome with its own event, not a defect
        if (isAccountPaymentRequired(limitError)) {
          return provisionPaidAccount({
            userId,
            workspaceId,
            platform: 'instagram',
            loginType: LOGIN_TYPE,
            accountFields: { ...accountFields, accountType: 'business' },
          });
        }
        await captureSocialConnectFailed({ userId, workspaceId, platform: 'instagram', reason: 'account_limit_reached', loginType: LOGIN_TYPE });
        // Reconnections above are already written; say why the rest were not.
        return NextResponse.redirect(`${connectionsUrl}?error=${accountLimitErrorCode(limitError)}`);
      }
      await adminDb.collection('social_accounts').add({
        ...accountFields,
        // Graph on Unified Login has no `account_type`; Professional either way.
        accountType: 'business',
        ownerId: userId,
        connectedBy: actorId,
        platform: 'instagram',
        connectedAt: Timestamp.now(),
        ...newAccountBillingFields(),
      });
      wrote++;
    }

    await adminDb.collection('workspaces').doc(workspaceId).update({
      'settings.socialMediaConnections.instagram': true,
      connectionsModifiedAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });
    await captureSocialConnected({
      userId,
      workspaceId,
      platform: 'instagram',
      loginType: LOGIN_TYPE,
      isReconnect: !!stateData.reauthAccountId,
      via: 'oauth_callback',
    });
    await nameWorkspaceAfterAccount(workspaceId);

    console.log(`[instagram unified] connected ${wrote} account(s) for workspace ${workspaceId}`);
    // `alreadyVia=facebook`: Facebook's list was already the route taken, so
    // Connections does not offer it as the way to another account (#158).
    const already =
      alreadyConnectedAs && wrote === 1 ? `&already=${encodeURIComponent(alreadyConnectedAs)}&alreadyVia=facebook` : '';
    const redirectPath = stateData.onboarding
      ? `/workspace/${workspaceId}/analytics?success=instagram_connected${already}`
      : `/workspace/${workspaceId}/connections?success=instagram_connected${already}`;
    return NextResponse.redirect(`${process.env.APP_URL}${redirectPath}`);
  } catch (error) {
    console.error('Error in Instagram Unified Login callback:', error);
    await reportSocialCallbackError({ error, platform: 'instagram', stage: 'callback' });
    let workspaceId = '';
    let catchUserId: string | undefined;
    try {
      const decoded = verifyConnectState<{ workspaceId?: string; userId?: string }>(state);
      workspaceId = decoded?.workspaceId || '';
      catchUserId = decoded?.userId || undefined;
    } catch (err) {
      // error-reporting: log-only — the state is read only to pick a nicer
      // redirect; the error redirect below works without it
      console.error('Failed to decode state in error handler:', err);
    }
    const redirectUrl = workspaceId
      ? `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=connection_failed&details=${encodeURIComponent(error instanceof Error ? error.message : 'Unknown error')}`
      : `${process.env.APP_URL}/home?error=connection_failed`;
    return redirectWithConnectFailure({
      userId: catchUserId,
      workspaceId: workspaceId || undefined,
      platform: 'instagram',
      loginType: LOGIN_TYPE,
      reason: 'connection_failed',
      redirectUrl,
    });
  }
}
