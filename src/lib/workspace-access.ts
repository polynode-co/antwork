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
