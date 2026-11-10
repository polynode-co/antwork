import { NextRequest, NextResponse } from 'next/server';
import { connectActorId } from '@/lib/client-links/actor';
import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyConnectState } from '@/lib/socials/oauth-state';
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
  TelegramApiError,
  checkChannelAccess,
  channelInputShape,
  isTelegramGroup,
  normalizeChannelRef,
  type ChannelAccess,
  type TelegramChat,
} from '@/lib/platforms/telegram/api';
import { workspaceBillingOwner } from '@/lib/workspace-access';

export const dynamic = 'force-dynamic';

/**
 * Telegram channel or group connect: the form at `/connect/telegram/sign-in`
 * posts the signed connect state and the chat (`@username`, `t.me/…` or a
 * numeric id) here.
 *
 * Nothing of the user's is sent or stored: no password, no token. Antwork's
 * bot (`TELEGRAM_BOT_TOKEN`) asks Telegram whether the chat is a channel (the
 * bot an administrator with "Post messages") or a group (the bot a member that
 * may send messages). If so, the chat is stored as the account: `accountId` is
 * its numeric chat id (stable across a username change), `accountHandle` its
 * public username, if any, and `accountType` `channel` or `group`.
 *
 * Answers JSON, not redirects, because the form posts with `fetch` and shows
 * a refusal inline. `redirectTo` is where the browser goes next.
 */

interface StateClaims {
  userId: string;
  workspaceId: string;
  onboarding?: boolean;
  reauthAccountId?: string | null;
}

/** The refusals the form explains inline. Codes, so the copy stays in i18n. */
type FailureCode =
  | 'invalid_request'
  | 'state_expired'
  | 'invalid_channel'
  | 'invite_link'
  | 'channel_title'
  | 'not_found'
  | 'not_channel'
  | 'bot_not_admin'
  | 'missing_post_right'
  | 'bot_not_member'
  | 'missing_send_right'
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

const PROBLEM_STATUS: Record<Exclude<ChannelAccess, { ok: true }>['problem'], number> = {
  not_found: 404,
  not_channel: 400,
  bot_not_admin: 403,
  missing_post_right: 403,
  bot_not_member: 403,
  missing_send_right: 403,
};

/**
 * The id as typed, when it is a plain negative id. `normalizeChannelRef` reads
 * `-123…` as Telegram Web K's channel address and adds the `-100`; a basic
 * group's own id has no `-100`, so a miss on the first is asked again as typed.
 */
function typedGroupId(raw: string, chatRef: string): string | null {
  const digits = raw.trim().replace(/[\s\u2212\u2013]/g, (c) => (c.trim() ? '-' : ''));
  return /^-\d{6,}$/.test(digits) && !digits.startsWith('-100') && digits !== chatRef ? digits : null;
}

export async function POST(request: NextRequest) {
  let body: { state?: unknown; channel?: unknown };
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

  const raw = typeof body.channel === 'string' ? body.channel : '';
  if (!raw.trim() || raw.length > 200) return refuse('invalid_request', 400);

  const fail = async (code: FailureCode, status: number, inputShape?: string) => {
    await captureSocialConnectFailed({ userId, workspaceId, platform: 'telegram', reason: code, inputShape });
    return refuse(code, status);
  };

  const chatRef = normalizeChannelRef(raw);
  if (!chatRef) {
    // The shape, never the text: it is the user's channel name.
    const shape = channelInputShape(raw);
    const code = shape === 'invite_link' ? 'invite_link' : shape === 'channel_title' ? 'channel_title' : 'invalid_channel';
    return fail(code, 400, shape);
  }

  let chat: TelegramChat;
  try {
    let access = await checkChannelAccess(chatRef);
    const asTyped = !access.ok && access.problem === 'not_found' ? typedGroupId(raw, chatRef) : null;
    if (asTyped) access = await checkChannelAccess(asTyped);
    if (!access.ok) return fail(access.problem, PROBLEM_STATUS[access.problem]);
    chat = access.chat;
  } catch (error) {
    if (error instanceof TelegramApiError && error.code === 429) return fail('rate_limited', 429);
    if (error instanceof TelegramApiError && error.code !== 401) {
      // error-reporting: log-only — Telegram itself failing (5xx, network) is
      // a `social_connect_failed` outcome, not a defect of ours
      console.warn('[telegram] channel check failed:', error.message);
      return fail('connection_failed', 502);
    }
    // Our bot token refused, or unset: a defect of ours, not of the channel.
    await reportSocialCallbackError({ error, platform: 'telegram', stage: 'profile_fetch', userId, workspaceId });
    return fail('connection_failed', 502);
  }

  try {
    await saveTelegramChannel({ userId, actorId, workspaceId, chat, reauthAccountId: claims.reauthAccountId });
  } catch (error) {
    if (error instanceof AccountCheckoutNeeded) {
      return asJsonRedirect(
        await provisionPaidAccount({
          userId,
          workspaceId,
          platform: 'telegram',
          accountFields: error.accountFields,
          existingAccountId: error.existingAccountId,
        }),
      );
    }
    if (isSocialAccountLimitReached(error)) {
      await captureSocialConnectFailed({ userId, workspaceId, platform: 'telegram', reason: 'account_limit_reached' });
      return NextResponse.json({ ok: true, redirectTo: connectionsUrl(workspaceId, `error=${error.code}`) });
    }
    await reportSocialCallbackError({ error, platform: 'telegram', stage: 'persist', userId, workspaceId });
    await captureSocialConnectFailed({ userId, workspaceId, platform: 'telegram', reason: 'connection_failed' });
    return refuse('connection_failed', 500);
  }

  await captureSocialConnected({
    userId,
    workspaceId,
    platform: 'telegram',
    isReconnect: !!claims.reauthAccountId,
    via: 'oauth_callback',
  });
  await nameWorkspaceAfterAccount(workspaceId);

  const redirectPath = claims.onboarding
    ? `/workspace/${workspaceId}/analytics?success=telegram_connected`
    : `/workspace/${workspaceId}/connections?success=telegram_connected`;
  return NextResponse.json({ ok: true, redirectTo: `${process.env.APP_URL}${redirectPath}` });
}

async function saveTelegramChannel(input: {
  userId: string;
  actorId: string;
  workspaceId: string;
  chat: TelegramChat;
  reauthAccountId?: string | null;
}) {
  const { userId, workspaceId, chat } = input;
  const db = getAdminDb();
  const chatId = String(chat.id);

  // No token fields: the chat publishes through Antwork's bot. Its photo is
  // left out on purpose: the download URL embeds the bot token.
  const account: Record<string, unknown> = {
    workspaceId,
    ownerId: userId,
    connectedBy: input.actorId,
    platform: 'telegram',
    accountId: chatId,
    accountName: chat.title?.trim() || (chat.username ? `@${chat.username}` : chatId),
    accountHandle: chat.username ?? '',
    accountType: isTelegramGroup(chat) ? 'group' : 'channel',
    isActive: true,
    connectedAt: new Date(),
    lastSyncAt: new Date(),
    tokenHealthStatus: 'healthy',
  };

  const existing = await db
    .collection('social_accounts')
    .where('workspaceId', '==', workspaceId)
    .where('ownerId', '==', userId)
    .where('platform', '==', 'telegram')
    .where('accountId', '==', chatId)
    .limit(1)
    .get();
  const reauthTarget = await resolveReauthTargetDoc(db, {
    reauthAccountId: input.reauthAccountId,
    workspaceId,
    userId,
    platform: 'telegram',
  });
  const updateDocId = !existing.empty ? existing.docs[0].id : reauthTarget?.id ?? null;

  if (!updateDocId) {
    const { checkSocialAccountLimit } = await import('@/lib/quota-helpers');
    try {
      await checkSocialAccountLimit(userId, 1, 'telegram', input.actorId);
    } catch (error) {
      if (isAccountPaymentRequired(error)) throw new AccountCheckoutNeeded(account);
      throw error;
    }
    await db.collection('social_accounts').add({ ...account, ...newAccountBillingFields() });
  } else {
    if (await reconnectRequiresPayment({ userId, actorId: input.actorId, existingAccountId: updateDocId, platform: 'telegram' })) {
      throw new AccountCheckoutNeeded(account, updateDocId);
    }
    await db
      .collection('social_accounts')
      .doc(updateDocId)
      .update({ ...account, connectedAt: Timestamp.now(), ...reconnectedAccountBillingFields() });
  }

  await db.collection('workspaces').doc(workspaceId).update({
    'settings.socialMediaConnections.telegram': true,
    connectionsModifiedAt: Timestamp.now(),
  });
}
