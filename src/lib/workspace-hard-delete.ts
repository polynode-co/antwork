import { getAdminDb } from '@/lib/firebase-admin';
import { accountPostCacheRefs } from '@/lib/platforms/account-post-caches';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import { StorageAdminService } from '@/services/storage-admin-service';
import { eraseWorkspaceUploads } from '@/lib/youtube-uploads/erase';
import { deleteWorkspaceInvites } from '@/lib/workspaces/invites';

const adminDb = getAdminDb();

/**
 * Permanently delete a workspace and all associated data across all collections.
 * This performs the full cascade: storage, social accounts, invitations,
 * knowledge base, posts, and the workspace document itself.
 */
export async function hardDeleteWorkspace(workspaceId: string): Promise<void> {
  // Get workspace data for cleanup references
  const workspaceRef = adminDb.collection('workspaces').doc(workspaceId);
  const workspaceDoc = await workspaceRef.get();
  // Delete workspace logo from storage if one is set on the workspace doc
  try {
    const logoUrl = workspaceDoc.exists ? (workspaceDoc.data()?.logoUrl as string | undefined) : undefined;
    if (logoUrl) {
      await StorageAdminService.deleteWorkspaceLogo(logoUrl);
    }
  } catch (error) {
    // error-reporting: log-only — best-effort teardown; the remaining deletions
    // still run and the workspace doc is removed either way
    console.warn('[Hard Delete] Error deleting workspace logo:', error);
  }

  // Delete all workspace media files
  try {
    await StorageAdminService.deleteWorkspaceMedia(workspaceId);
  } catch (error) {
    // error-reporting: log-only — best-effort teardown; the remaining deletions
    // still run and the workspace doc is removed either way
    console.warn('[Hard Delete] Error deleting workspace media:', error);
  }

  // Delete the videos approved for YouTube, with their private copies
  try {
    await eraseWorkspaceUploads(workspaceId);
  } catch (error) {
    // error-reporting: log-only — best-effort teardown; the remaining deletions
    // still run and the workspace doc is removed either way
    console.warn('[Hard Delete] Error deleting YouTube uploads:', error);
  }

  // Delete all social accounts
  try {
    const socialAccountsQuery = await adminDb.collection('social_accounts')
      .where('workspaceId', '==', workspaceId)
      .get();

    for (const accountDoc of socialAccountsQuery.docs) {
      await accountDoc.ref.delete();
      for (const ref of accountPostCacheRefs<FirebaseFirestore.DocumentReference>(adminDb, accountDoc.id)) {
        await ref.delete();
      }
    }
  } catch (error) {
    // error-reporting: log-only — best-effort teardown; the remaining deletions
    // still run and the workspace doc is removed either way
    console.warn('[Hard Delete] Error deleting social accounts:', error);
  }

  // Delete its invites, pending or used: they hold invitees' email addresses.
  try {
    await deleteWorkspaceInvites(workspaceId);
  } catch (error) {
    // error-reporting: log-only — best-effort teardown; the remaining deletions
    // still run and the workspace doc is removed either way
    console.warn('[Hard Delete] Error deleting invites:', error);
  }

  // Delete knowledge base document
  try {
    const knowledgeBaseRef = adminDb.collection('knowledge_base').doc(workspaceId);
    const knowledgeBaseDoc = await knowledgeBaseRef.get();
    if (knowledgeBaseDoc.exists) {
      await knowledgeBaseRef.delete();
    }
  } catch (error) {
    // error-reporting: log-only — best-effort teardown; the remaining deletions
    // still run and the workspace doc is removed either way
    console.warn('[Hard Delete] Error deleting knowledge base:', error);
  }

  // Delete all posts for this workspace and cancel Cloud Tasks
  try {
    const postsQuery = await adminDb.collection('posts')
      .where('workspaceId', '==', workspaceId)
      .get();

    for (const postDoc of postsQuery.docs) {
      const postData = postDoc.data();
      const cloudTaskName = postData?.cloudTaskName as string | undefined;
      if (cloudTaskName) {
        await CloudTasksService.cancelScheduledPost(cloudTaskName);
      }
      await postDoc.ref.delete();
    }
  } catch (error) {
    // error-reporting: log-only — best-effort teardown; the remaining deletions
    // still run and the workspace doc is removed either way
    console.warn('[Hard Delete] Error deleting posts:', error);
  }

  // Finally, delete the workspace document itself
  if (workspaceDoc.exists) {
    await workspaceRef.delete();
  }
}
