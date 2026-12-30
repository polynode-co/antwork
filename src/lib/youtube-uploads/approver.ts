import { getAdminDb } from '@/lib/firebase-admin';
import { isGivenBackAccount, isPendingPaymentAccount } from '@/lib/socials/billable-account';
import { tokenCanPublish } from '@/lib/socials/account-attention';
import { can, roleIn } from '@/lib/workspace-roles';

/**
 * Who may approve an upload: the workspace's owner, and the person who
 * connected that channel. Checked here on every approval and every change to
 * an approved video, whatever the page showed.
 */

type Json = Record<string, unknown>;

export interface ReviewWorkspace {
  id: string;
  ownerId: string;
  data: Json;
}

/** The workspace, when this person may work on its posts. */
export async function reviewWorkspace(uid: string, workspaceId: string): Promise<ReviewWorkspace | null> {
  const data = (await getAdminDb().collection('workspaces').doc(workspaceId).get()).data() as Json | undefined;
  if (!data || data.isActive === false) return null;
  const role = roleIn(data, uid);
  if (!role || !can(role, 'send_post', true)) return null;
  return { id: workspaceId, ownerId: String(data.ownerId ?? ''), data };
}

export function mayApprove(uid: string, workspace: Pick<ReviewWorkspace, 'ownerId'>, account: Json | undefined): boolean {
  return Boolean(uid) && (uid === workspace.ownerId || uid === account?.connectedBy);
}

/** A YouTube channel of this workspace, connected or not. */
export async function loadChannel(workspaceId: string, accountId: string): Promise<Json | null> {
  const account = (await getAdminDb().collection('social_accounts').doc(accountId).get()).data() as Json | undefined;
  return account && account.platform === 'youtube' && account.workspaceId === workspaceId ? account : null;
}

/** `mayApprove` from ids alone, for the older paths a person's own yes still goes through. */
export async function ownsYouTubeApproval(uid: string, workspaceId: string, accountId: string): Promise<boolean> {
  const [workspace, channel] = await Promise.all([reviewWorkspace(uid, workspaceId), accountId ? loadChannel(workspaceId, accountId) : null]);
  return workspace !== null && mayApprove(uid, workspace, channel ?? undefined);
}

/** Whether a channel can take an upload now. */
export function channelConnected(account: Json | null | undefined): boolean {
  return Boolean(
    account &&
      account.isActive === true &&
      !isGivenBackAccount(account) &&
      !isPendingPaymentAccount(account) &&
      !account.youtubeDataDeletedAt &&
      tokenCanPublish(account.tokenHealthStatus as string | undefined),
  );
}
