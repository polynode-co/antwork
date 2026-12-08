import { randomUUID } from 'crypto';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import type { InstagramLoginType } from '@/lib/socials/instagram-login-type';
import { ADD_RETURNED_HANDLES_PARAM, ADD_RETURNED_SESSION_PARAM } from '@/lib/socials/instagram-returned-params';

/**
 * An Instagram account a reconnect came back with instead of the one being
 * reconnected, kept so Connections can offer to add it (#158).
 *
 * A reconnect never writes another account onto the one it is for (#3520).
 * But the account that came back is often the one the person was trying to
 * reach: on a phone, Instagram Login answers for whoever the Instagram app is
 * logged into, and Facebook's screen lists every account linked to the
 * person's Pages. So the callback keeps what it would have written for that
 * account, in `oauth_sessions` for ten minutes like the pickers' sessions,
 * and the wrong-account notice offers "Add @B": one press, the same token,
 * through `/api/socials/instagram/add-returned`.
 */
export const RETURNED_ACCOUNTS_PURPOSE = 'instagram_add_returned';


const SESSION_TTL_MS = 10 * 60 * 1000;

export interface ReturnedInstagramAccount {
  username: string;
  /** Instagram's picture URL, stored when the account is added, not before. */
  profilePictureUrl?: string | null;
  /** The `social_accounts` fields the callback built for it, token included. */
  fields: Record<string, unknown>;
}

interface ReturnedAccountsSession {
  purpose: typeof RETURNED_ACCOUNTS_PURPOSE;
  platform: 'instagram';
  userId: string;
  actorId: string;
  workspaceId: string;
  loginType: InstagramLoginType;
  accounts: ReturnedInstagramAccount[];
  expiresAtTimestamp: Timestamp;
}

/**
 * Keep the accounts for the offer. Answers the session id, or null when there
 * is nothing to offer or the write failed: the notice then says what it said
 * before, without the add action.
 */
export async function parkReturnedInstagramAccounts(
  db: Firestore,
  input: {
    workspaceId: string;
    userId: string;
    actorId: string;
    loginType: InstagramLoginType;
    accounts: ReturnedInstagramAccount[];
  },
): Promise<string | null> {
  if (input.accounts.length === 0) return null;
  const sessionId = `instagram_add_${Date.now()}_${randomUUID()}`;
  try {
    await db.collection('oauth_sessions').doc(sessionId).set({
      purpose: RETURNED_ACCOUNTS_PURPOSE,
      platform: 'instagram',
      userId: input.userId,
      actorId: input.actorId,
      workspaceId: input.workspaceId,
      loginType: input.loginType,
      accounts: input.accounts,
      createdAt: Timestamp.now(),
      expiresAtTimestamp: Timestamp.fromDate(new Date(Date.now() + SESSION_TTL_MS)),
    });
    return sessionId;
  } catch (error) {
    // error-reporting: log-only — the offer is extra; the wrong-account notice
    // still names both accounts and offers the reconnect
    console.warn('[instagram] could not keep the returned account for the add offer:', error instanceof Error ? error.message : error);
    return null;
  }
}

/**
 * The session's accounts, spent on read so one offer adds once. Null when it
 * is gone, expired, or not this person's for this workspace.
 */
export async function takeReturnedInstagramAccounts(
  db: Firestore,
  sessionId: string | null | undefined,
  who: { workspaceId: string; actorId: string },
): Promise<Pick<ReturnedAccountsSession, 'accounts' | 'loginType'> | null> {
  if (!sessionId || !sessionId.startsWith('instagram_add_')) return null;
  const ref = db.collection('oauth_sessions').doc(sessionId);
  const snap = await ref.get();
  const data = (snap.exists ? snap.data() : undefined) as ReturnedAccountsSession | undefined;
  if (!data || data.purpose !== RETURNED_ACCOUNTS_PURPOSE) return null;
  if (data.workspaceId !== who.workspaceId || data.actorId !== who.actorId) return null;
  await ref.delete();
  if (data.expiresAtTimestamp && data.expiresAtTimestamp.toDate() < new Date()) return null;
  if (!Array.isArray(data.accounts) || data.accounts.length === 0) return null;
  return { accounts: data.accounts, loginType: data.loginType };
}

/** The wrong-account redirect, with the offer attached when there is one. */
export function withAddReturnedOffer(url: string, sessionId: string | null, usernames: readonly string[]): string {
  if (!sessionId || usernames.length === 0) return url;
  const next = new URL(url);
  next.searchParams.set(ADD_RETURNED_SESSION_PARAM, sessionId);
  next.searchParams.set(
    ADD_RETURNED_HANDLES_PARAM,
    usernames
      .slice(0, 3)
      .map((h) => `@${h.replace(/^@/, '')}`)
      .join(', '),
  );
  return next.toString();
}
