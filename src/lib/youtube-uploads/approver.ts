import { hasFeature } from '@/lib/billing/agency-features';
import { getAdminDb } from '@/lib/firebase-admin';
import { isGivenBackAccount, isPendingPaymentAccount } from '@/lib/socials/billable-account';
import { tokenCanPublish } from '@/lib/socials/account-attention';
import { can, roleIn, type WorkspaceRole } from '@/lib/workspace-roles';

/**
 * Who may approve an upload: the workspace's owner, and the person who
 * connected that channel. Where the workspace requires approval, that person
 * also has to be one of its reviewers. Checked here on every approval and every change to
 * an approved video, whatever the page showed.
 */

type Json = Record<string, unknown>;

export interface ReviewWorkspace {
  id: string;
  ownerId: string;
  data: Json;
  /** Whether this person's yes is enough here: no approval is required, or they may give it. */
  decides: boolean;
}

/** The same rule as a held post (`approvalHold`, `canDecideApproval`), for someone who may send. */
async function decidesIn(data: Json, role: WorkspaceRole, ownerId: string): Promise<boolean> {
  if ((data.settings as Json | undefined)?.requireApproval !== true || can(role, 'approve_post', true)) return true;
  if (!(await hasFeature(ownerId, 'approvals'))) return true;
  return can(role, 'approve_post', await hasFeature(ownerId, 'roles'));
}

/** The workspace, when this person may work on its posts. */
export async function reviewWorkspace(uid: string, workspaceId: string): Promise<ReviewWorkspace | null> {
  const data = (await getAdminDb().collection('workspaces').doc(workspaceId).get()).data() as Json | undefined;
  if (!data || data.isActive === false) return null;
  const role = roleIn(data, uid);
  if (!role || !can(role, 'send_post', true)) return null;
  const ownerId = String(data.ownerId ?? '');
  return { id: workspaceId, ownerId, data, decides: await decidesIn(data, role, ownerId) };
}

/** The channel is theirs to answer for: the workspace's owner, or whoever connected it. */
export function ownsChannel(uid: string, workspace: Pick<ReviewWorkspace, 'ownerId'>, account: Json | undefined): boolean {
  return Boolean(uid) && (uid === workspace.ownerId || uid === account?.connectedBy);
}

export function mayApprove(uid: string, workspace: Pick<ReviewWorkspace, 'ownerId' | 'decides'>, account: Json | undefined): boolean {
  return workspace.decides && ownsChannel(uid, workspace, account);
}

/** A YouTube channel of this workspace, connected or not. */
export async function loadChannel(workspaceId: string, accountId: string): Promise<Json | null> {
  const account = (await getAdminDb().collection('social_accounts').doc(accountId).get()).data() as Json | undefined;
  return account && account.platform === 'youtube' && account.workspaceId === workspaceId ? account : null;
}

/**
 * `ownsChannel` from ids alone, for the older paths a person's own yes still
 * goes through. Those hold the post for a reviewer afterwards (`approvalHold`).
 */
export async function ownsYouTubeApproval(uid: string, workspaceId: string, accountId: string): Promise<boolean> {
  const [workspace, channel] = await Promise.all([reviewWorkspace(uid, workspaceId), accountId ? loadChannel(workspaceId, accountId) : null]);
  return workspace !== null && ownsChannel(uid, workspace, channel ?? undefined);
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
