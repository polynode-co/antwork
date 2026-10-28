import { getAdminDb } from '@/lib/firebase-admin';
import { hasFeature } from '@/lib/billing/agency-features';
import { can, roleIn, type WorkspaceAction, type WorkspaceRole } from '@/lib/workspace-roles';

/**
 * Workspace authorization that reads Firestore: membership, role, and whether
 * the owner's plan turns roles on. The rules themselves (`can`, `roleIn`) are
 * pure and live in `lib/workspace-roles.ts`, re-exported here.
 */
export { can, isMemberRole, roleIn } from '@/lib/workspace-roles';
export type { MemberRole, WorkspaceAction, WorkspaceRole } from '@/lib/workspace-roles';

async function readWorkspaceData(workspaceId: string): Promise<Record<string, unknown> | undefined> {
  const doc = await getAdminDb().collection('workspaces').doc(workspaceId).get();
  return doc.exists ? (doc.data() as Record<string, unknown>) : undefined;
}

/** The caller's role in the workspace, or null when they are not a member. One document read. */
export async function workspaceRole(
  userId: string | undefined,
  workspaceId: string | undefined
): Promise<WorkspaceRole | null> {
  if (!userId || !workspaceId) return null;
  return roleIn(await readWorkspaceData(workspaceId), userId);
}

export interface WorkspaceAccess {
  role: WorkspaceRole;
  ownerId: string;
  /** Whether the owner's plan turns roles on (Agency). */
  rolesOn: boolean;
}

/**
 * Role, owner and whether roles apply, for a route that decides several
 * things at once. Null when the caller is not a member. Reads the workspace
 * and, for a member who is not the owner, the owner's plan.
 */
export async function workspaceAccess(
  userId: string | undefined,
  workspaceId: string | undefined
): Promise<WorkspaceAccess | null> {
  if (!userId || !workspaceId) return null;
  const data = await readWorkspaceData(workspaceId);
  const role = roleIn(data, userId);
  if (!role) return null;
  const ownerId = String(data?.ownerId ?? '');
  return { role, ownerId, rolesOn: await hasFeature(ownerId, 'roles') };
}

/**
 * Whether `userId` may take `action` in the workspace: membership, role and
 * plan in one call. An action every member may take under roles too
 * (editing and sending posts) skips the plan read.
 */
export async function canInWorkspace(
  userId: string | undefined,
  workspaceId: string | undefined,
  action: WorkspaceAction
): Promise<boolean> {
  if (!userId || !workspaceId) return false;
  const data = await readWorkspaceData(workspaceId);
  const role = roleIn(data, userId);
  if (!role) return false;
  if (can(role, action, true)) return true;
  return can(role, action, await hasFeature(String(data?.ownerId ?? ''), 'roles'));
}

/**
 * Server-side workspace authorization check.
 *
 * Returns true only if `userId` is the owner or a member of an active
 * workspace. Use this in API routes that act on a resource scoped to a
 * workspace to prevent horizontal privilege escalation (IDOR) — verifying the
 * Firebase token alone proves identity, not that the caller belongs to the
 * workspace the request targets.
 */
export async function isWorkspaceMember(
  userId: string | undefined,
  workspaceId: string | undefined
): Promise<boolean> {
  return (await workspaceRole(userId, workspaceId)) !== null;
}

/**
 * Who pays for a workspace: its owner. Members are free, so every billing and
 * quota record a member's action creates (a connected account, a post) is
 * written with `ownerId` = this uid, and the member goes in `connectedBy` /
 * `createdBy`. Falls back to `actorId` for a workspace that cannot be read,
 * which is the single-member case every caller already handled.
 */
export async function workspaceBillingOwner(
  workspaceId: string,
  actorId: string
): Promise<string> {
  const doc = await getAdminDb().collection('workspaces').doc(workspaceId).get();
  const ownerId = doc.data()?.ownerId;
  return typeof ownerId === 'string' && ownerId ? ownerId : actorId;
}
