import { getAdminDb } from '@/lib/firebase-admin';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import { StorageAdminService } from '@/services/storage-admin-service';
import { vertexSearchService } from '@/services/vertex-search-service';

const adminDb = getAdminDb();

/**
 * Cancel all Cloud Tasks for scheduled posts in a workspace.
 * Used during soft-delete to prevent posts from firing during the grace period.
 */
export async function cancelWorkspaceScheduledTasks(workspaceId: string): Promise<void> {
  const postsQuery = await adminDb.collection('posts')
    .where('workspaceId', '==', workspaceId)
    .get();

  for (const postDoc of postsQuery.docs) {
    const postData = postDoc.data();
    const cloudTaskNames = postData?.cloudTaskNames;
    const legacyCloudTaskName = postData?.cloudTaskName;

    if (cloudTaskNames) {
      await CloudTasksService.cancelScheduledPostTasks(cloudTaskNames);
    } else if (legacyCloudTaskName) {
      await CloudTasksService.cancelScheduledPost(legacyCloudTaskName);
    }
  }
}

/**
 * Permanently delete a workspace and all associated data across all collections.
 * This performs the full cascade: storage, Vertex AI, social accounts, invitations,
 * brand extractions, knowledge base, campaigns, posts, campaign plans, brand DNA,
 * and the workspace document itself.
 */
export async function hardDeleteWorkspace(workspaceId: string): Promise<void> {
  // Get workspace data for cleanup references
  const workspaceRef = adminDb.collection('workspaces').doc(workspaceId);
  const workspaceDoc = await workspaceRef.get();
  const workspaceData = workspaceDoc.exists ? workspaceDoc.data() : null;

  // Delete workspace logo from storage if it exists in brand DNA
  try {
    const brandDnaRef = adminDb.collection('brand_dna').doc(workspaceId);
    const brandDnaDoc = await brandDnaRef.get();
    if (brandDnaDoc.exists) {
      const brandDna = brandDnaDoc.data();
      const logoUrl = brandDna?.brandIdentity?.branding?.logo;
      if (logoUrl) {
        await StorageAdminService.deleteWorkspaceLogo(logoUrl);
      }
    }
  } catch (error) {
    console.warn('[Hard Delete] Error deleting workspace logo:', error);
  }

  // Delete all workspace media files
  try {
    await StorageAdminService.deleteWorkspaceMedia(workspaceId);
  } catch (error) {
    console.warn('[Hard Delete] Error deleting workspace media:', error);
  }

  // Delete Vertex AI Search datastore if it exists
  try {
    const dataStoreId = workspaceData?.searchConfig?.dataStoreId;
    if (dataStoreId) {
      await vertexSearchService.deleteDataStore(dataStoreId);
    }
  } catch (error) {
    console.warn('[Hard Delete] Error deleting Vertex AI datastore:', error);
  }

  // Delete all social accounts
  try {
    const socialAccountsQuery = await adminDb.collection('social_accounts')
      .where('workspaceId', '==', workspaceId)
      .get();

    for (const accountDoc of socialAccountsQuery.docs) {
      await accountDoc.ref.delete();
    }
  } catch (error) {
    console.warn('[Hard Delete] Error deleting social accounts:', error);
  }

  // Delete all workspace invitations
  try {
    const invitationsQuery = await adminDb.collection('workspace_invitations')
      .where('workspaceId', '==', workspaceId)
      .get();

    for (const invitationDoc of invitationsQuery.docs) {
      await invitationDoc.ref.delete();
    }
  } catch (error) {
    console.warn('[Hard Delete] Error deleting workspace invitations:', error);
  }

  // Delete brand extraction jobs
  try {
    const brandExtractionsQuery = await adminDb.collection('brand_extractions')
      .where('workspaceId', '==', workspaceId)
      .get();

    for (const extractionDoc of brandExtractionsQuery.docs) {
      await extractionDoc.ref.delete();
    }
  } catch (error) {
    console.warn('[Hard Delete] Error deleting brand extractions:', error);
  }

  // Delete knowledge base document
  try {
    const knowledgeBaseRef = adminDb.collection('knowledge_base').doc(workspaceId);
    const knowledgeBaseDoc = await knowledgeBaseRef.get();
    if (knowledgeBaseDoc.exists) {
      await knowledgeBaseRef.delete();
    }
  } catch (error) {
    console.warn('[Hard Delete] Error deleting knowledge base:', error);
  }

  // Delete all campaigns and their associated data
  const campaignsQuery = await adminDb.collection('campaigns')
    .where('workspaceId', '==', workspaceId)
    .get();

  for (const campaignDoc of campaignsQuery.docs) {
    const campaignId = campaignDoc.id;

    // Delete all posts for this campaign and cancel Cloud Tasks
    const postsQuery = await adminDb.collection('posts')
      .where('campaignId', '==', campaignId)
      .get();

    for (const postDoc of postsQuery.docs) {
      const postData = postDoc.data();
      const cloudTaskNames = postData?.cloudTaskNames;
      const legacyCloudTaskName = postData?.cloudTaskName;

      if (cloudTaskNames) {
        await CloudTasksService.cancelScheduledPostTasks(cloudTaskNames);
      } else if (legacyCloudTaskName) {
        await CloudTasksService.cancelScheduledPost(legacyCloudTaskName);
      }

      await postDoc.ref.delete();
    }

    // Delete campaign plan
    try {
      const planDoc = await adminDb.collection('campaign_plans').doc(campaignId).get();
      if (planDoc.exists) {
        await planDoc.ref.delete();
      }
    } catch (planError) {
      console.error(`[Hard Delete] Error deleting campaign plan ${campaignId}:`, planError);
    }

    // Delete the campaign
    await campaignDoc.ref.delete();
  }

  // Delete orphaned posts (posts with workspaceId but no campaignId)
  try {
    const orphanedPostsQuery = await adminDb.collection('posts')
      .where('workspaceId', '==', workspaceId)
      .get();

    for (const postDoc of orphanedPostsQuery.docs) {
      const postData = postDoc.data();
      const cloudTaskNames = postData?.cloudTaskNames;
      const legacyCloudTaskName = postData?.cloudTaskName;

      if (cloudTaskNames) {
        await CloudTasksService.cancelScheduledPostTasks(cloudTaskNames);
      } else if (legacyCloudTaskName) {
        await CloudTasksService.cancelScheduledPost(legacyCloudTaskName);
      }

      await postDoc.ref.delete();
    }
  } catch (error) {
    console.warn('[Hard Delete] Error deleting orphaned posts:', error);
  }

  // Delete brand DNA document
  try {
    const brandDnaRef = adminDb.collection('brand_dna').doc(workspaceId);
    const brandDnaDoc = await brandDnaRef.get();
    if (brandDnaDoc.exists) {
      await brandDnaRef.delete();
    }
  } catch (error) {
    console.warn('[Hard Delete] Error deleting brand DNA:', error);
  }

  // Delete AI chat histories for this workspace
  try {
    const chatHistoryQuery = await adminDb.collection('ai_chat_history')
      .where('workspaceId', '==', workspaceId)
      .get();

    for (const chatDoc of chatHistoryQuery.docs) {
      await chatDoc.ref.delete();
    }
  } catch (error) {
    console.warn('[Hard Delete] Error deleting AI chat histories:', error);
  }

  // Finally, delete the workspace document itself
  if (workspaceDoc.exists) {
    await workspaceRef.delete();
  }
}
