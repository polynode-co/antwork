import { getAdminDb, getAdminStorage } from '@/lib/firebase-admin';
import { getSocialProfileImagePath } from '@/lib/storage-admin';

/** Delete one account's stored profile picture; one already gone is fine. */
export async function deleteStoredProfilePicture(workspaceId: string, platform: string, accountId: string): Promise<void> {
  await getAdminStorage()
    .bucket()
    .file(getSocialProfileImagePath(workspaceId, platform, accountId))
    .delete({ ignoreNotFound: true });
}

/**
 * Delete the pictures an account picker stored for accounts that were left unselected.
 *
 * The picker stores one per account it offers, at the path a connection would
 * use, so an account with a document in the workspace, connected or not, keeps
 * its picture.
 */
export async function deleteUnusedPickerPictures(
  workspaceId: string,
  platform: string,
  accountIds: readonly string[],
): Promise<void> {
  for (const accountId of new Set(accountIds)) {
    const used = await getAdminDb()
      .collection('social_accounts')
      .where('workspaceId', '==', workspaceId)
      .where('platform', '==', platform)
      .where('accountId', '==', accountId)
      .limit(1)
      .get();
    if (used.empty) await deleteStoredProfilePicture(workspaceId, platform, accountId);
  }
}
