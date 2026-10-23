import { getAdminDb } from '@/lib/firebase-admin';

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
  if (!userId || !workspaceId) return false;
  const doc = await getAdminDb().collection('workspaces').doc(workspaceId).get();
  if (!doc.exists) return false;
  const data = doc.data();
  if (data?.isActive === false) return false;
  return (
    data?.ownerId === userId ||
    (Array.isArray(data?.members) && data.members.includes(userId))
  );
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
