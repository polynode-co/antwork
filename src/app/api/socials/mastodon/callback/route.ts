import { NextRequest, NextResponse } from 'next/server';
import { connectActorId } from '@/lib/client-links/actor';
import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyConnectState } from '@/lib/socials/oauth-state';
import { respondToBadConnectState } from '@/lib/socials/bad-connect-state';
import { oncePerCode } from '@/lib/socials/callback-once';
import { resolveReauthTargetDoc } from '@/lib/socials/reauth-target';
import {
  captureSocialConnected,
  captureSocialConnectFailed,
  redirectWithConnectFailure,
  reportSocialCallbackError,
} from '@/lib/social-connect-analytics';
import { nameWorkspaceAfterAccount } from '@/lib/workspace-naming';
import { isAccountPaymentRequired, isSocialAccountLimitReached } from '@/lib/quota-helpers';
import { newAccountBillingFields, reconnectedAccountBillingFields } from '@/lib/socials/account-billing';
import {
  AccountCheckoutNeeded,
  provisionPaidAccount,
  reconnectRequiresPayment,
} from '@/lib/socials/provision-over-allowance';
import { respondToTokenExchangeFailure } from '@/lib/socials/token-exchange-failure';
import { respondToConnectFailure, respondToProviderError } from '@/lib/socials/provider-error';
import { workspaceBillingOwner } from '@/lib/workspace-access';
import { assertPublicUrl } from '@/lib/ssrf-safe-fetch';
import {
  MASTODON_DEFAULT_MAX_CHARACTERS,
  MastodonApiError,
  accountKey,
  instanceHost,
  verifyCredentials,
  type MastodonAccount,
} from '@/lib/platforms/mastodon/api';
import { exchangeCode, forgetStoredApp, readStoredApp } from '@/lib/platforms/mastodon/oauth';

export const dynamic = 'force-dynamic';

/**
 * Mastodon OAuth callback: the user's own server sends them back here with a
 * code and the state `/api/socials/mastodon/authorize` signed.
 *
 * The server, Antwork's client id on it and the post limit all come from
 * that state, never from the query: the code is exchanged only at the server
 * the state names, with the client stored for it. Mastodon tokens do not
 * expire and there is no refresh token.
 */

interface StateClaims {
  userId: string;
  workspaceId: string;
  onboarding?: boolean;
  reauthAccountId?: string | null;
  instance?: string;
  clientId?: string;
  maxCharacters?: number;
  v?: string;
}

export const GET = oncePerCode('mastodon', handleCallback);

async function handleCallback(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get('code');
  const state = searchParams.get('state');
  const error = searchParams.get('error');

  if (error) {
    return respondToProviderError({
      platform: 'mastodon',
      state,
      error,
      errorReason: searchParams.get('error_description'),
      failureCode: 'mastodon_auth_failed',
    });
  }
  if (!code || !state) {
    return NextResponse.redirect(`${process.env.APP_URL}/home?error=missing_parameters`);
  }

  const claims = verifyConnectState<StateClaims>(state);
  if (!claims?.userId || !claims.workspaceId || !claims.instance || !claims.clientId) {
    return respondToBadConnectState('mastodon', state);
  }
  const { workspaceId, instance: origin } = claims;
  // A client link's connect is `client:<linkId>`; the state's userId is then the owner.
  const actorId = connectActorId(claims);
  // Members are free: the workspace owner pays for every account, so billing,
  // the allowance and the duplicate checks run as the owner.
  const userId = await workspaceBillingOwner(workspaceId, actorId);

  try {
    const host = instanceHost(origin);
    const app = await readStoredApp(host);
    // A client that is not the one the consent screen was opened with (it was
    // replaced in between) cannot redeem this code.
    if (!app || app.clientId !== claims.clientId) {
      return respondToConnectFailure({ platform: 'mastodon', workspaceId, userId, code: 'mastodon_auth_failed' });
    }

    let accessToken: string;
    try {
      ({ accessToken } = await exchangeCode({ origin, app, code, codeVerifier: claims.v }));
    } catch (exchangeError) {
      if (exchangeError instanceof MastodonApiError && exchangeError.status >= 400 && exchangeError.status < 500) {
        // `invalid_client`: the server no longer knows our app (an admin
        // removed it). Forget it, so the next attempt registers a new one.
        if (JSON.stringify(exchangeError.body ?? '').includes('invalid_client')) await forgetStoredApp(host);
        return respondToTokenExchangeFailure({
          status: exchangeError.status,
          body: JSON.stringify(exchangeError.body ?? exchangeError.message),
          platform: 'mastodon',
          userId,
          workspaceId,
        });
      }
      throw exchangeError;
    }

    const profile = await verifyCredentials(origin, accessToken);
    if (!profile.id || !profile.username) {
      return respondToConnectFailure({ platform: 'mastodon', workspaceId, userId, code: 'mastodon_auth_failed' });
    }

    await saveMastodonAccount({
      userId,
      actorId,
      workspaceId,
      origin,
      profile,
      accessToken,
      maxCharacters: claims.maxCharacters || MASTODON_DEFAULT_MAX_CHARACTERS,
      reauthAccountId: claims.reauthAccountId,
    });

    await captureSocialConnected({
      userId,
      workspaceId,
      platform: 'mastodon',
      isReconnect: !!claims.reauthAccountId,
      via: 'oauth_callback',
    });
    await nameWorkspaceAfterAccount(workspaceId);

    const redirectPath = claims.onboarding
      ? `/workspace/${workspaceId}/analytics?success=mastodon_connected`
      : `/workspace/${workspaceId}/connections?success=mastodon_connected`;
    return NextResponse.redirect(`${process.env.APP_URL}${redirectPath}`);
  } catch (caught) {
    if (caught instanceof AccountCheckoutNeeded) {
      return provisionPaidAccount({
        userId,
        workspaceId,
        platform: 'mastodon',
        accountFields: caught.accountFields,
        existingAccountId: caught.existingAccountId,
      });
    }
    if (isSocialAccountLimitReached(caught)) {
      await captureSocialConnectFailed({ userId, workspaceId, platform: 'mastodon', reason: 'account_limit_reached' });
      return NextResponse.redirect(`${process.env.APP_URL}/workspace/${workspaceId}/connections?error=${caught.code}`);
    }

    console.error('Mastodon OAuth callback error:', caught);
    await reportSocialCallbackError({ error: caught, platform: 'mastodon', stage: 'callback', userId, workspaceId });
    return redirectWithConnectFailure({
      userId,
      workspaceId,
      platform: 'mastodon',
      reason: 'connection_failed',
      redirectUrl: `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=connection_failed`,
    });
  }
}

/**
 * The avatar URL as the server gave it, when it is https on a public host.
 * Not copied into our storage: that download would be a server-side fetch of
 * a URL a self-hosted server chooses, following redirects, so the browser
 * loads it instead.
 */
async function publicAvatar(profile: MastodonAccount): Promise<string | null> {
  const candidate = profile.avatar_static || profile.avatar;
  if (!candidate) return null;
  try {
    return (await assertPublicUrl(candidate)).toString();
  } catch {
    // error-reporting: log-only — the avatar is decoration; the account is
    // saved without one
    return null;
  }
}

/**
 * Mastodon tokens do not expire. `expiresAt` is still required: the pre-publish
 * token check (`token-validation-service`) and the health check refuse an
 * account without one, so every publish failed with "needs to be reconnected"
 * (live test, 2026-10-24). It gets a date nobody reaches; the health check
 * judges a Mastodon account on `verify_credentials` alone. Same as Discord.
 */
const TOKEN_EXPIRY_PLACEHOLDER_MS = 10 * 365 * 24 * 60 * 60 * 1000;

async function saveMastodonAccount(input: {
  userId: string;
  actorId: string;
  workspaceId: string;
  origin: string;
  profile: MastodonAccount;
  accessToken: string;
  maxCharacters: number;
  reauthAccountId?: string | null;
}) {
  const { userId, workspaceId, origin, profile } = input;
  const db = getAdminDb();
  const host = instanceHost(origin);
  const accountId = accountKey(host, profile.id);

  const account: Record<string, unknown> = {
    workspaceId,
    ownerId: userId,
    connectedBy: input.actorId,
    platform: 'mastodon',
    accountId,
    accountName: profile.display_name?.trim() || profile.username,
    accountHandle: `${profile.username}@${host}`,
    accountType: 'personal',
    instanceUrl: origin,
    maxCharacters: input.maxCharacters,
    accessToken: input.accessToken,
    expiresAt: Timestamp.fromMillis(Date.now() + TOKEN_EXPIRY_PLACEHOLDER_MS),
    isActive: true,
    connectedAt: new Date(),
    lastSyncAt: new Date(),
    tokenHealthStatus: 'healthy',
  };
  const avatar = await publicAvatar(profile);
  if (avatar) account.profileImageUrl = avatar;

  const existing = await db
    .collection('social_accounts')
    .where('workspaceId', '==', workspaceId)
    .where('ownerId', '==', userId)
    .where('platform', '==', 'mastodon')
    .where('accountId', '==', accountId)
    .limit(1)
    .get();
  const reauthTarget = await resolveReauthTargetDoc(db, {
    reauthAccountId: input.reauthAccountId,
    workspaceId,
    userId,
    platform: 'mastodon',
  });
  const updateDocId = !existing.empty ? existing.docs[0].id : reauthTarget?.id ?? null;

  if (!updateDocId) {
    const { checkSocialAccountLimit } = await import('@/lib/quota-helpers');
    try {
      await checkSocialAccountLimit(userId, 1, 'mastodon', input.actorId);
    } catch (error) {
      if (isAccountPaymentRequired(error)) throw new AccountCheckoutNeeded(account);
      throw error;
    }
    await db.collection('social_accounts').add({ ...account, ...newAccountBillingFields() });
  } else {
    if (await reconnectRequiresPayment({ userId, actorId: input.actorId, existingAccountId: updateDocId, platform: 'mastodon' })) {
      throw new AccountCheckoutNeeded(account, updateDocId);
    }
    await db
      .collection('social_accounts')
      .doc(updateDocId)
      .update({ ...account, connectedAt: Timestamp.now(), ...reconnectedAccountBillingFields() });
  }

  await db.collection('workspaces').doc(workspaceId).update({
    'settings.socialMediaConnections.mastodon': true,
    connectionsModifiedAt: Timestamp.now(),
  });
}
