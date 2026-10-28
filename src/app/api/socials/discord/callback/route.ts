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
import {
  DiscordApiError,
  getWebhook,
  parseWebhookUrl,
  webhookAvatarUrl,
  type DiscordWebhook,
  type WebhookCredentials,
} from '@/lib/platforms/discord/api';
import { workspaceBillingOwner } from '@/lib/workspace-access';

export const dynamic = 'force-dynamic';

/**
 * Discord: the form at `/connect/discord/sign-in` posts the signed connect
 * state and a channel webhook URL here.
 *
 * The URL is parsed, never fetched: `parseWebhookUrl` accepts only Discord's
 * own hosts and the request that verifies it goes to `discord.com/api`, built
 * from the parsed id and token. That `GET` needs no other credential and
 * answers with the webhook's name, channel and server, which are stored. The
 * token is the account's `accessToken`; the URL itself is not stored, logged
 * or put in any analytics event.
 *
 * Answers JSON, not redirects, because the form posts with `fetch` and shows a
 * refusal inline. `redirectTo` is where the browser goes next.
 */

interface StateClaims {
  userId: string;
  workspaceId: string;
  onboarding?: boolean;
  reauthAccountId?: string | null;
}

/**
 * A webhook has no expiry. `expiresAt` is required by the health check and
 * read by the Reconnect badge, so it gets a date nobody reaches; the health
 * check judges a Discord account on its probe alone.
 */
const WEBHOOK_EXPIRY_PLACEHOLDER_MS = 10 * 365 * 24 * 60 * 60 * 1000;

/** The refusals the form explains inline. Codes, so the copy stays in i18n. */
type FailureCode =
  | 'invalid_request'
  | 'state_expired'
  | 'not_webhook_url'
  | 'webhook_not_found'
  | 'unsupported_webhook'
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
  let body: { state?: unknown; webhookUrl?: unknown };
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
  // the allowance and the duplicate checks run as the owner.
  const userId = await workspaceBillingOwner(workspaceId, actorId);

  const raw = typeof body.webhookUrl === 'string' ? body.webhookUrl : '';
  if (!raw.trim() || raw.length > 300) return refuse('invalid_request', 400);

  const fail = async (code: FailureCode, status: number) => {
    await captureSocialConnectFailed({ userId, workspaceId, platform: 'discord', reason: code });
    return refuse(code, status);
  };

  const creds = parseWebhookUrl(raw);
  if (!creds) return fail('not_webhook_url', 400);

  let hook: DiscordWebhook;
  try {
    hook = await getWebhook(creds);
  } catch (error) {
    // error-reporting: log-only — Discord is a third party: a deleted webhook,
    // a rate limit or an outage there is a `social_connect_failed` outcome,
    // not a defect of ours
    if (error instanceof DiscordApiError) {
      if (error.status === 401 || error.status === 404) return fail('webhook_not_found', 404);
      if (error.status === 429) return fail('rate_limited', 429);
    }
    // The message, never the URL: the token is in it.
    console.warn('[discord] webhook read failed:', error instanceof Error ? error.message : 'unknown');
    return fail('connection_failed', 502);
  }

  // Only an incoming webhook (type 1) can be executed with its token, and only
  // one in a server has a channel link.
  if (hook.type !== 1 || !hook.guild_id) return fail('unsupported_webhook', 400);

  try {
    await saveDiscordAccount({ userId, actorId, workspaceId, creds, hook, reauthAccountId: claims.reauthAccountId });
  } catch (error) {
    if (error instanceof AccountCheckoutNeeded) {
      return asJsonRedirect(
        await provisionPaidAccount({
          userId,
          workspaceId,
          platform: 'discord',
          accountFields: error.accountFields,
          existingAccountId: error.existingAccountId,
        }),
      );
    }
    if (isSocialAccountLimitReached(error)) {
      await captureSocialConnectFailed({ userId, workspaceId, platform: 'discord', reason: 'account_limit_reached' });
      return NextResponse.json({ ok: true, redirectTo: connectionsUrl(workspaceId, `error=${error.code}`) });
    }
    await reportSocialCallbackError({ error, platform: 'discord', stage: 'persist', userId, workspaceId });
    await captureSocialConnectFailed({ userId, workspaceId, platform: 'discord', reason: 'connection_failed' });
    return refuse('connection_failed', 500);
  }

  await captureSocialConnected({
    userId,
    workspaceId,
    platform: 'discord',
    isReconnect: !!claims.reauthAccountId,
    via: 'oauth_callback',
  });
  // The account's name is the webhook's, which the form asks the user to set
  // to what their posts should show (Discord's default is "Captain Hook").
  await nameWorkspaceAfterAccount(workspaceId);

  const redirectPath = claims.onboarding
    ? `/workspace/${workspaceId}/analytics?success=discord_connected`
    : `/workspace/${workspaceId}/connections?success=discord_connected`;
  return NextResponse.json({ ok: true, redirectTo: `${process.env.APP_URL}${redirectPath}` });
}

async function saveDiscordAccount(input: {
  userId: string;
  actorId: string;
  workspaceId: string;
  creds: WebhookCredentials;
  hook: DiscordWebhook;
  reauthAccountId?: string | null;
}) {
  const { userId, workspaceId, creds, hook } = input;
  const db = getAdminDb();
  const name = hook.name?.trim() || 'Discord webhook';

  const account: Record<string, unknown> = {
    workspaceId,
    ownerId: userId,
    connectedBy: input.actorId,
    platform: 'discord',
    // The webhook id: one connected account is one webhook, so one channel.
    accountId: hook.id,
    accountName: name,
    accountHandle: name,
    accountType: 'personal',
    // The secret half of the webhook URL. A key ending in Token, so every
    // browser and agent read already drops it (`public-account.ts`).
    accessToken: creds.token,
    expiresAt: Timestamp.fromMillis(Date.now() + WEBHOOK_EXPIRY_PLACEHOLDER_MS),
    discordChannelId: hook.channel_id,
    discordGuildId: hook.guild_id,
    isActive: true,
    connectedAt: new Date(),
    lastSyncAt: new Date(),
    tokenHealthStatus: 'healthy',
  };

  const avatar = webhookAvatarUrl(hook);
  if (avatar) {
    const stored = await storeSocialProfileImage(avatar, workspaceId, 'discord', hook.id);
    if (stored) account.profileImageUrl = stored;
  }

  const existing = await db
    .collection('social_accounts')
    .where('workspaceId', '==', workspaceId)
    .where('ownerId', '==', userId)
    .where('platform', '==', 'discord')
    .where('accountId', '==', hook.id)
    .limit(1)
    .get();
  const reauthTarget = await resolveReauthTargetDoc(db, {
    reauthAccountId: input.reauthAccountId,
    workspaceId,
    userId,
    platform: 'discord',
  });
  const updateDocId = !existing.empty ? existing.docs[0].id : reauthTarget?.id ?? null;

  if (!updateDocId) {
    const { checkSocialAccountLimit } = await import('@/lib/quota-helpers');
    try {
      await checkSocialAccountLimit(userId, 1, 'discord', input.actorId);
    } catch (error) {
      if (isAccountPaymentRequired(error)) throw new AccountCheckoutNeeded(account);
      throw error;
    }
    await db.collection('social_accounts').add({ ...account, ...newAccountBillingFields() });
  } else {
    if (await reconnectRequiresPayment({ userId, actorId: input.actorId, existingAccountId: updateDocId, platform: 'discord' })) {
      throw new AccountCheckoutNeeded(account, updateDocId);
    }
    await db
      .collection('social_accounts')
      .doc(updateDocId)
      .update({ ...account, connectedAt: Timestamp.now(), ...reconnectedAccountBillingFields() });
  }

  await db.collection('workspaces').doc(workspaceId).update({
    'settings.socialMediaConnections.discord': true,
    connectionsModifiedAt: Timestamp.now(),
  });
}
