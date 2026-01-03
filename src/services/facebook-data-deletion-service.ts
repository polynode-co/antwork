import { getAdminDb } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import * as admin from 'firebase-admin';

export interface DataDeletionRequest {
  userId: string;
  confirmationCode: string;
  requestedAt: Date;
  status: 'pending' | 'completed' | 'failed';
  platformUserId?: string;
  platform?: 'facebook' | 'threads' | 'instagram';
}

/**
 * Service for handling Facebook, Instagram, and Threads data deletion requests
 * Used for user-initiated data deletion requests via the data deletion instructions URL
 * 
 * Supports deletion across all Meta platforms (Facebook, Instagram, Threads).
 * When platform is not specified, searches all Meta platforms to find matching accounts.
 */
export class FacebookDataDeletionService {
  
  /**
   * Delete Facebook, Instagram, or Threads related data for a specific user ID
   * Only deletes data from social_accounts collection as per Meta's requirements
   * 
   * When platform is not specified, checks all Meta platforms (facebook, instagram, threads)
   * to find and delete the matching account.
   */
  static async deleteUserData(platformUserId: string, confirmationCode: string, platform?: 'facebook' | 'threads' | 'instagram'): Promise<void> {
    try {
      const db = getAdminDb();
      
      // If platform is specified, search only that platform
      // Otherwise, search all Meta platforms (facebook, instagram, threads)
      const platformsToSearch: Array<'facebook' | 'threads' | 'instagram'> = platform 
        ? [platform]
        : ['facebook', 'instagram', 'threads'];
      
      console.log(`Starting Meta data deletion for user: ${platformUserId}${platform ? ` (${platform})` : ' (checking all platforms)'}`);
      
      // Search across all specified platforms
      // Meta sends app-scoped user ID in deletion requests
      // IMPORTANT: All Facebook pages connected by the same user share the same appScopedUserId
      // When a user removes the app, ALL their Facebook pages should be deleted
      const foundAccounts: Array<{ doc: admin.firestore.QueryDocumentSnapshot; platform: 'facebook' | 'threads' | 'instagram' }> = [];
      let foundPlatform: 'facebook' | 'threads' | 'instagram' | null = null;
      
      for (const searchPlatform of platformsToSearch) {
        // First try to match by appScopedUserId (preferred for Meta platforms)
        // IMPORTANT: Don't use limit(1) - we need to find ALL accounts with this appScopedUserId
        // All Facebook pages from the same user share the same appScopedUserId
        let socialAccountQuery = await db.collection('social_accounts')
          .where('appScopedUserId', '==', platformUserId)
          .where('platform', '==', searchPlatform)
          .get();

        // If no match by appScopedUserId, fall back to accountId (for backwards compatibility)
        // Note: accountId matching is page-specific, so this should only match one account
        if (socialAccountQuery.empty) {
          socialAccountQuery = await db.collection('social_accounts')
            .where('accountId', '==', platformUserId)
            .where('platform', '==', searchPlatform)
            .get();
        }

        if (!socialAccountQuery.empty) {
          // Found accounts for this platform - add them all to the deletion list
          foundPlatform = searchPlatform;
          foundAccounts.push(...socialAccountQuery.docs.map(doc => ({ doc, platform: searchPlatform })));
          const matchedBy = socialAccountQuery.docs[0].data().appScopedUserId === platformUserId ? 'appScopedUserId' : 'accountId';
          console.log(`Found ${socialAccountQuery.docs.length} ${searchPlatform} account(s) (matched by ${matchedBy}) - will delete all ${searchPlatform} data`);
          // Continue searching other platforms to see if there are matches there too
          // (though typically Meta sends platform-specific user_ids)
        }
      }

      if (foundAccounts.length === 0) {
        console.log(`No Meta social account found with ID: ${platformUserId} across platforms: ${platformsToSearch.join(', ')}`);
        console.log(`This is normal if the user removed the app before connecting, or if the user_id doesn't match any connected account`);
        // Still log the deletion request even if no account found
        // This ensures we have a record for Meta's compliance
        await this.logDeletionRequest(platformUserId, confirmationCode, platformUserId, platform || 'facebook');
        // Mark as completed since there's nothing to delete
        await this.updateDeletionStatus(confirmationCode, 'completed');
        return;
      }

      // Get ownerId from first account (all accounts should have the same ownerId)
      const ownerId = foundAccounts[0].doc.data().ownerId;
      const accountPlatform = foundPlatform!;
      
      // Verify we're only deleting the platform that matches the user_id
      // Meta sends platform-specific user_ids, so this should only match one platform
      console.log(`Deleting ${foundAccounts.length} ${accountPlatform} account(s) for user ${ownerId} (${accountPlatform} user_id: ${platformUserId})`);

      // Log the deletion request
      await this.logDeletionRequest(platformUserId, confirmationCode, ownerId, accountPlatform);

      // Delete ALL social account connections for this appScopedUserId and platform
      // This handles the case where a user has multiple Facebook pages connected
      const deletePromises = foundAccounts.map(account => account.doc.ref.delete());
      await Promise.all(deletePromises);

      // Update deletion status
      await this.updateDeletionStatus(confirmationCode, 'completed');

      console.log(`Successfully deleted ${foundAccounts.length} ${accountPlatform} account(s) for user: ${ownerId} (${accountPlatform} ID: ${platformUserId})`);

    } catch (error) {
      console.error(`Error deleting Meta data for user ${platformUserId}:`, error);
      // Ensure we have a deletion request logged even on error
      try {
        await this.logDeletionRequest(platformUserId, confirmationCode, platformUserId, platform || 'facebook');
        await this.updateDeletionStatus(confirmationCode, 'failed');
      } catch (logError) {
        console.error('Error logging deletion request:', logError);
      }
      throw error;
    }
  }

  /**
   * Delete user account data
   */
  private static async deleteUserAccountData(userId: string): Promise<void> {
    const db = getAdminDb();
    const batch = db.batch();
    
    // Delete user document
    const userRef = db.collection('users').doc(userId);
    batch.delete(userRef);

    // Delete user settings
    const settingsRef = db.collection('userSettings').doc(userId);
    batch.delete(settingsRef);

    // Delete user preferences
    const preferencesRef = db.collection('userPreferences').doc(userId);
    batch.delete(preferencesRef);

    await batch.commit();
  }

  /**
   * Delete user posts
   */
  private static async deleteUserPosts(userId: string): Promise<void> {
    const db = getAdminDb();
    const postsQuery = await db.collection('posts')
      .where('userId', '==', userId)
      .get();

    const batch = db.batch();
    postsQuery.docs.forEach(doc => {
      batch.delete(doc.ref);
    });

    if (!postsQuery.empty) {
      await batch.commit();
    }
  }

  /**
   * Delete user workspaces
   */
  private static async deleteUserWorkspaces(userId: string): Promise<void> {
    const db = getAdminDb();
    const workspacesQuery = await db.collection('workspaces')
      .where('ownerId', '==', userId)
      .get();

    // Import vertex search service for datastore deletion
    const { vertexSearchService } = await import('./vertex-search-service');

    // Delete each workspace individually to ensure proper cleanup
    for (const workspaceDoc of workspacesQuery.docs) {
      const workspaceData = workspaceDoc.data();
      const workspaceId = workspaceDoc.id;
      
      // Delete Vertex AI Search datastore if it exists
      try {
        const dataStoreId = workspaceData?.searchConfig?.dataStoreId;
        if (dataStoreId) {
          console.log(`[FB Data Deletion] Deleting Vertex AI datastore: ${dataStoreId}`);
          await vertexSearchService.deleteDataStore(dataStoreId);
          console.log(`[FB Data Deletion] Successfully deleted Vertex AI datastore: ${dataStoreId}`);
        }
      } catch (error) {
        console.warn(`[FB Data Deletion] Error deleting Vertex AI datastore for workspace ${workspaceId}:`, error);
        // Continue with deletion even if datastore deletion fails
      }
      
      // Delete the workspace document
      await workspaceDoc.ref.delete();
    }
  }

  /**
   * Delete user campaigns
   */
  private static async deleteUserCampaigns(userId: string): Promise<void> {
    const db = getAdminDb();
    const campaignsQuery = await db.collection('campaigns')
      .where('userId', '==', userId)
      .get();

    const batch = db.batch();
    campaignsQuery.docs.forEach(doc => {
      batch.delete(doc.ref);
    });

    if (!campaignsQuery.empty) {
      await batch.commit();
    }
  }

  /**
   * Delete user feedback
   */
  private static async deleteUserFeedback(userId: string): Promise<void> {
    const db = getAdminDb();
    const feedbackQuery = await db.collection('feedback')
      .where('userId', '==', userId)
      .get();

    const batch = db.batch();
    feedbackQuery.docs.forEach(doc => {
      batch.delete(doc.ref);
    });

    if (!feedbackQuery.empty) {
      await batch.commit();
    }
  }

  /**
   * Delete user subscriptions
   */
  private static async deleteUserSubscriptions(userId: string): Promise<void> {
    const db = getAdminDb();
    const subscriptionsQuery = await db.collection('subscriptions')
      .where('userId', '==', userId)
      .get();

    const batch = db.batch();
    subscriptionsQuery.docs.forEach(doc => {
      batch.delete(doc.ref);
    });

    if (!subscriptionsQuery.empty) {
      await batch.commit();
    }
  }

  /**
   * Log deletion request for audit purposes
   */
  private static async logDeletionRequest(
    platformUserId: string, 
    confirmationCode: string, 
    userId: string,
    platform: 'facebook' | 'threads' | 'instagram'
  ): Promise<void> {
    const db = getAdminDb();
    const deletionRequest: DataDeletionRequest = {
      userId,
      confirmationCode,
      requestedAt: new Date(),
      status: 'pending',
      platformUserId,
      platform
    };

    await db.collection('dataDeletionRequests').doc(confirmationCode).set(deletionRequest);
  }

  /**
   * Update deletion request status
   */
  private static async updateDeletionStatus(
    confirmationCode: string, 
    status: 'completed' | 'failed'
  ): Promise<void> {
    const db = getAdminDb();
    await db.collection('dataDeletionRequests').doc(confirmationCode).update({
      status,
      completedAt: FieldValue.serverTimestamp()
    });
  }

  /**
   * Get deletion request status
   */
  static async getDeletionStatus(confirmationCode: string): Promise<DataDeletionRequest | null> {
    const db = getAdminDb();
    const doc = await db.collection('dataDeletionRequests').doc(confirmationCode).get();
    
    if (!doc.exists) {
      return null;
    }

    const rawData = doc.data();
    if (!rawData) {
      return null;
    }
    
    // Convert Firestore Timestamp to Date if needed
    let requestedAt: Date;
    if (rawData.requestedAt && typeof rawData.requestedAt === 'object' && 'toDate' in rawData.requestedAt) {
      requestedAt = (rawData.requestedAt as unknown as admin.firestore.Timestamp).toDate();
    } else if (rawData.requestedAt instanceof Date) {
      requestedAt = rawData.requestedAt;
    } else {
      requestedAt = new Date(rawData.requestedAt);
    }
    
    const data: DataDeletionRequest = {
      ...rawData,
      requestedAt
    } as DataDeletionRequest;
    
    return data;
  }
}


