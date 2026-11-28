import { getAdminDb } from '@/lib/firebase-admin';

/**
 * Drop the accounts that sit in one of the owner's deleted workspaces.
 *
 * Deleting a workspace (`DELETE /api/workspace/[id]`) is a soft delete: the
 * workspace gets `isActive: false` and a `purgeAfter`, and its
 * `social_accounts` documents stay as they were. Every owner-wide account
 * read (`countBillableAccounts`, `accountsByAge`, `/api/socials/owned`)
 * queries by `ownerId` alone, so until #3583 those accounts kept their slot
 * under the plan's limit, were offered in "Choose active accounts", and could
 * not be disconnected, because their workspace is gone. Seen on prd
 * 2026-11-28: an owner paused an account to connect in another workspace.
 *
 * Filtered on read rather than written at delete time, so it also holds for
 * workspaces deleted before this, and a workspace brought back would count
 * its accounts again. One query, over the owner's deleted workspaces only.
 * An account with no `workspaceId` is kept.
 */
export async function withoutDeletedWorkspaces<T extends { data(): FirebaseFirestore.DocumentData }>(
  userId: string,
  docs: T[]
): Promise<T[]> {
  if (docs.length === 0) return docs;
  const deleted = await getAdminDb()
    .collection('workspaces')
    .where('ownerId', '==', userId)
    .where('isActive', '==', false)
    .get();
  if (deleted.docs.length === 0) return docs;
  const ids = new Set(deleted.docs.map((doc) => doc.id));
  return docs.filter((doc) => {
    const workspaceId = doc.data()?.workspaceId;
    return typeof workspaceId !== 'string' || !ids.has(workspaceId);
  });
}
