import { getAdminDb } from '@/lib/firebase-admin';
import { ownerHasComments } from '@/lib/billing/analytics-access';
import { billingUrl } from '@/lib/billing/limit-reply';
import { mintConnectToken } from '@/lib/mcp-connect-token';
import { reauthUrl, resumeCheckoutUrl } from '@/lib/posts/account-guard';
import { reportServerError } from '@/lib/server-error-reporting';
import { firstCommentFor, FIRST_COMMENT_PAID_PLAN_NOTE } from '@/lib/platforms/common/first-comment';
import type { SocialAccount } from '@/types/database';
import { firstCommentNeedsReconnect, firstCommentReconnectNote, firstCommentUnavailableNote } from './first-comment';

/**
 * What a draft, edit, schedule or publish result carries when its first
 * comment will not post: on Free (`upgradeUrl`), on an account whose grant
 * lacks the comment permission (`reconnectUrl`), or, with no link, on one
 * Antwork cannot comment for yet.
 */
export type FirstCommentNotice =
  | { firstCommentNote: string }
  | { firstCommentNote: string; upgradeUrl: string }
  | { firstCommentNote: string; reconnectUrl: string };

type CheckedAccount = Pick<SocialAccount, 'accountType'> & Partial<SocialAccount> & { platform?: unknown };

/**
 * Said before the publish, so nobody learns it from a post that went out
 * without its comment.
 *
 * The first comment is a paid-plan feature (like comment replies). A caller
 * who sets one on Free keeps it, and hears so: the publish skips it with
 * `paid_plan` until the workspace owner upgrades. On a paid plan, an account
 * connected before Antwork asked for the comment permission would fail it with
 * `missing_permission` once the post is live (#3371); the caller hears that
 * with the account's reconnect link. Free is said before that: a reconnect
 * there would post nothing either. An account Antwork cannot comment for yet
 * (YouTube without `youtube.force-ssl`, #493) is said before both, since
 * neither an upgrade nor a reconnect would post it.
 *
 * One per request: the owner's plan is read once, and only when a post in
 * the request has a first comment. `actorId` signs the reconnect link for the
 * person acting (MCP); without it the link is the Connections page (the API).
 * Fails open like `ownerHasComments`: an unread plan or account says nothing,
 * and the publish decides again.
 */
export function firstCommentCheck(workspaceId: string, opts: { actorId?: string | null } = {}) {
  let locked: Promise<boolean> | null = null;
  const isLocked = async (): Promise<boolean> => {
    try {
      const ws = await getAdminDb().collection('workspaces').doc(workspaceId).get();
      return !(await ownerHasComments(ws.data()?.ownerId));
    } catch {
      // error-reporting: log-only — an unread workspace keeps the note out; the publish decides again.
      return false;
    }
  };
  const loadAccount = async (accountId: string): Promise<CheckedAccount | null> => {
    try {
      const snap = await getAdminDb().collection('social_accounts').doc(accountId).get();
      const data = snap.exists ? (snap.data() as CheckedAccount | undefined) : undefined;
      return data && data.workspaceId === workspaceId ? data : null;
    } catch {
      // error-reporting: log-only — an unread account keeps the note out; the publish decides again.
      return null;
    }
  };
  let token: Promise<string | null> | null = null;
  const reconnectUrl = async (platform: string, accountId: string): Promise<string> => {
    const actorId = opts.actorId;
    if (actorId) {
      token ??= (async () => {
        try {
          return mintConnectToken(actorId, workspaceId);
        } catch (error) {
          // Only an unset MCP_CONNECT_SECRET throws: our deployment, not the user's input.
          await reportServerError(error, 'comments.first_comment.mint', { workspaceId });
          return null;
        }
      })();
      const signed = reauthUrl(workspaceId, actorId, platform, accountId, await token);
      if (signed) return signed;
    }
    return resumeCheckoutUrl(workspaceId);
  };

  return async (
    platformMetadata: unknown,
    accountId: string | null | undefined,
    account?: CheckedAccount | null,
  ): Promise<FirstCommentNotice | null> => {
    if (!accountId || !firstCommentFor(platformMetadata, accountId)) return null;
    const checked = account ?? (await loadAccount(accountId));
    const platform = typeof checked?.platform === 'string' ? checked.platform : '';
    const unavailable = checked && platform ? firstCommentUnavailableNote(platform, checked) : null;
    if (unavailable) return { firstCommentNote: unavailable };
    locked ??= isLocked();
    if (await locked) {
      return {
        firstCommentNote: FIRST_COMMENT_PAID_PLAN_NOTE,
        upgradeUrl: billingUrl('first_comment', { plan: 'builder', reason: 'comments', workspaceId }),
      };
    }
    if (!checked || !platform || !firstCommentNeedsReconnect(platform, checked)) return null;
    return { firstCommentNote: firstCommentReconnectNote(platform), reconnectUrl: await reconnectUrl(platform, accountId) };
  };
}
