import { NextRequest, NextResponse } from 'next/server';
import { connectActorId } from '@/lib/client-links/actor';
import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyConnectState } from '@/lib/socials/oauth-state';
import { storeSocialProfileImage } from '@/lib/storage-admin';
import { resolveReauthTargetDoc } from '@/lib/socials/reauth-target';
import {
  captureSocialConnected,
  captureSocialConnectFailed,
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
import { SsrfError } from '@/lib/ssrf-safe-fetch';
import {
  BLUESKY_PUBLIC_APPVIEW,
  BlueskyApiError,
  assertUsablePds,
  createSession,
  normalizeIdentifier,
  pdsFromDidDoc,
  serviceForIdentifier,
  xrpc,
  type BlueskySession,
} from '@/lib/platforms/bluesky/api';
import { sessionTokenFields } from '@/lib/platforms/bluesky/token';
import { workspaceBillingOwner } from '@/lib/workspace-access';

export const dynamic = 'force-dynamic';

/**
 * Bluesky sign-in: the form at `/connect/bluesky/sign-in` posts the signed
 * connect state, the handle (or email) and an app password here.
 *
 * The "callback" of the OAuth platforms, with the provider step done by us:
 * `com.atproto.server.createSession` against the account's own PDS. What is
 * stored is the DID, the handle, the PDS and the two session JWTs. The app
 * password is used for this one call and never written anywhere: not to
 * Firestore, not to a log line, not to an analytics event.
 *
 * Answers JSON, not redirects, because the form posts with `fetch` and has to
 * show a wrong password inline. `redirectTo` is where the browser goes next.
 */

interface StateClaims {
  userId: string;
  workspaceId: string;
  onboarding?: boolean;
  reauthAccountId?: string | null;
}

/** App passwords are four groups of four: `abcd-efgh-ijkl-mnop`. */
const APP_PASSWORD = /^[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$/i;

/** The refusals the form explains inline. Codes, so the copy stays in i18n. */
type FailureCode =
  | 'invalid_request'
  | 'state_expired'
  | 'not_app_password'
  | 'invalid_credentials'
  | 'account_unavailable'
  | 'pds_not_allowed'
  | 'rate_limited'
  | 'connection_failed';

function refuse(code: FailureCode, status: number) {
  return NextResponse.json({ ok: false, code }, { status });
}

/** A redirect from the shared billing helpers, as the JSON this route speaks. */
function asJsonRedirect(res: NextResponse): NextResponse {
  const location = res.headers.get('location');
  const out = NextResponse.json({ ok: true, redirectTo: location });
  for (const cookie of res.cookies.getAll()) out.cookies.set(cookie);
  return out;
}

function connectionsUrl(workspaceId: string, query: string) {
  return `${process.env.APP_URL}/workspace/${workspaceId}/connections?${query}`;
}

export async function POST(request: NextRequest) {
  let body: { state?: unknown; identifier?: unknown; appPassword?: unknown };
  try {
    body = await request.json();
  } catch {
    // error-reporting: log-only — a malformed request body is the client's
    // refusal, answered below
    return refuse('invalid_request', 400);
  }

  const claims = verifyConnectState<StateClaims>(typeof body.state === 'string' ? body.state : null);
  if (!claims?.userId || !claims.workspaceId) return refuse('state_expired', 401);
  const { workspaceId } = claims;
  // A client link's connect is `client:<linkId>`; the state's userId is then the owner.
  const actorId = connectActorId(claims);
  // Members are free: the workspace owner pays for every account, so billing,
  // the allowance and the duplicate checks run as the owner. The signed-in
  // member who connected it is `connectedBy`.
  const userId = await workspaceBillingOwner(workspaceId, actorId);

  const identifier = typeof body.identifier === 'string' ? normalizeIdentifier(body.identifier) : '';
  const appPassword = typeof body.appPassword === 'string' ? body.appPassword.trim() : '';
  if (!identifier || !appPassword || identifier.length > 253) return refuse('invalid_request', 400);

  const fail = async (code: FailureCode, status: number) => {
    await captureSocialConnectFailed({ userId, workspaceId, platform: 'bluesky', reason: code });
    return refuse(code, status);
  };

  // An account password signs in too, but a session made with it can change
  // the password and delete the account. Only an app password, which the user
  // can revoke on its own, is accepted.
  if (!APP_PASSWORD.test(appPassword)) return fail('not_app_password', 400);

  let session: BlueskySession;
  let pdsUrl: string;
  try {
    const service = await assertUsablePds(await serviceForIdentifier(identifier));
    session = await createSession(service, identifier, appPassword);
    pdsUrl = await assertUsablePds(pdsFromDidDoc(session.didDoc) ?? service);
  } catch (error) {
    // error-reporting: log-only — the PDS is a third party: a refused sign-in,
    // a 5xx or a network failure there is a `social_connect_failed` outcome,
    // not a defect of ours
    if (error instanceof SsrfError) return fail('pds_not_allowed', 400);
    if (error instanceof BlueskyApiError) {
      if (error.status === 401 || error.code === 'AuthenticationRequired') return fail('invalid_credentials', 401);
      if (error.code === 'AccountTakedown' || error.code === 'AccountDeactivated') return fail('account_unavailable', 403);
      if (error.status === 429) return fail('rate_limited', 429);
    }
    console.warn('[bluesky] createSession failed:', error instanceof Error ? error.message : error);
    return fail('connection_failed', 502);
  }

  if (session.active === false) return fail('account_unavailable', 403);

  try {
    await saveBlueskyAccount({ userId, actorId, workspaceId, session, pdsUrl, reauthAccountId: claims.reauthAccountId });
  } catch (error) {
    if (error instanceof AccountCheckoutNeeded) {
      return asJsonRedirect(
        await provisionPaidAccount({
          userId,
          workspaceId,
          platform: 'bluesky',
          accountFields: error.accountFields,
          existingAccountId: error.existingAccountId,
        }),
      );
    }
    if (isSocialAccountLimitReached(error)) {
      await captureSocialConnectFailed({ userId, workspaceId, platform: 'bluesky', reason: 'account_limit_reached' });
      return NextResponse.json({ ok: true, redirectTo: connectionsUrl(workspaceId, `error=${error.code}`) });
    }
    await reportSocialCallbackError({ error, platform: 'bluesky', stage: 'persist', userId, workspaceId });
    await captureSocialConnectFailed({ userId, workspaceId, platform: 'bluesky', reason: 'connection_failed' });
    return refuse('connection_failed', 500);
  }

  await captureSocialConnected({
    userId,
    workspaceId,
    platform: 'bluesky',
    isReconnect: !!claims.reauthAccountId,
    via: 'oauth_callback',
  });
  await nameWorkspaceAfterAccount(workspaceId);

  const redirectPath = claims.onboarding
    ? `/workspace/${workspaceId}/analytics?success=bluesky_connected`
    : `/workspace/${workspaceId}/connections?success=bluesky_connected`;
  return NextResponse.json({ ok: true, redirectTo: `${process.env.APP_URL}${redirectPath}` });
}

interface ProfileView {
  displayName?: string;
  avatar?: string;
}

async function readProfile(did: string): Promise<ProfileView> {
  try {
    return await xrpc<ProfileView>(BLUESKY_PUBLIC_APPVIEW, 'app.bsky.actor.getProfile', {
      params: { actor: did },
      timeoutMs: 8_000,
    });
  } catch (error) {
    // error-reporting: log-only — the profile is decoration; the account is
    // saved with its handle as the name
    console.warn('[bluesky] profile read failed:', error instanceof Error ? error.message : error);
    return {};
  }
}

async function saveBlueskyAccount(input: {
  userId: string;
  actorId: string;
  workspaceId: string;
  session: BlueskySession;
  pdsUrl: string;
  reauthAccountId?: string | null;
}) {
  const { userId, workspaceId, session, pdsUrl } = input;
  const db = getAdminDb();
  const profile = await readProfile(session.did);

  const account: Record<string, unknown> = {
    workspaceId,
    ownerId: userId,
    connectedBy: input.actorId,
    platform: 'bluesky',
    accountId: session.did,
    accountName: profile.displayName?.trim() || session.handle,
    accountHandle: session.handle,
    accountType: 'personal',
    pdsUrl,
    ...sessionTokenFields(session),
    isActive: true,
    connectedAt: new Date(),
    lastSyncAt: new Date(),
    tokenHealthStatus: 'healthy',
  };

  if (profile.avatar) {
    const stored = await storeSocialProfileImage(profile.avatar, workspaceId, 'bluesky', session.did);
    if (stored) account.profileImageUrl = stored;
  }

  const existing = await db
    .collection('social_accounts')
    .where('workspaceId', '==', workspaceId)
    .where('ownerId', '==', userId)
    .where('platform', '==', 'bluesky')
    .where('accountId', '==', session.did)
    .limit(1)
    .get();
  const reauthTarget = await resolveReauthTargetDoc(db, {
    reauthAccountId: input.reauthAccountId,
    workspaceId,
    userId,
    platform: 'bluesky',
  });
  const updateDocId = !existing.empty ? existing.docs[0].id : reauthTarget?.id ?? null;

  if (!updateDocId) {
    const { checkSocialAccountLimit } = await import('@/lib/quota-helpers');
    try {
      await checkSocialAccountLimit(userId, 1, 'bluesky', input.actorId);
    } catch (error) {
      if (isAccountPaymentRequired(error)) throw new AccountCheckoutNeeded(account);
      throw error;
    }
    await db.collection('social_accounts').add({ ...account, ...newAccountBillingFields() });
  } else {
    if (await reconnectRequiresPayment({ userId, actorId: input.actorId, existingAccountId: updateDocId, platform: 'bluesky' })) {
      throw new AccountCheckoutNeeded(account, updateDocId);
    }
    await db
      .collection('social_accounts')
      .doc(updateDocId)
      .update({ ...account, connectedAt: Timestamp.now(), ...reconnectedAccountBillingFields() });
  }

  await db.collection('workspaces').doc(workspaceId).update({
    'settings.socialMediaConnections.bluesky': true,
    connectionsModifiedAt: Timestamp.now(),
  });
}
