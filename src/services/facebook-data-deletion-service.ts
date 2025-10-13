import { getAdminDb } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';

export interface DataDeletionRequest {
  userId: string;
  confirmationCode: string;
  requestedAt: Date;
  status: 'pending' | 'completed' | 'failed';
  facebookUserId?: string;
}

/**
 * Service for handling Facebook data deletion requests
 * Implements Meta's requirements for data deletion callbacks
 */
export class FacebookDataDeletionService {
  
  /**
   * Delete Facebook-related data for a specific Facebook user ID
   * Only deletes data from social_accounts collection as per Meta's requirements
   */
  static async deleteUserData(facebookUserId: string, confirmationCode: string): Promise<void> {
    try {
      console.log(`Starting Facebook data deletion for user: ${facebookUserId}`);
      
      const db = getAdminDb();
      
      // 1. Find Facebook social account by accountId
      const socialAccountQuery = await db.collection('social_accounts')
        .where('accountId', '==', facebookUserId)
        .where('platform', '==', 'facebook')
        .limit(1)
        .get();

      if (socialAccountQuery.empty) {
        console.log(`No Facebook social account found with ID: ${facebookUserId}`);
        return;
      }

      const socialAccountDoc = socialAccountQuery.docs[0];
      const ownerId = socialAccountDoc.data().ownerId;

      // 2. Log the deletion request
      await this.logDeletionRequest(facebookUserId, confirmationCode, ownerId);

      // 3. Delete the Facebook social account connection
      await socialAccountDoc.ref.delete();

      // 4. Update deletion status
      await this.updateDeletionStatus(confirmationCode, 'completed');

      console.log(`Successfully deleted Facebook data for user: ${ownerId} (Facebook ID: ${facebookUserId})`);

    } catch (error) {
      console.error(`Error deleting Facebook data for user ${facebookUserId}:`, error);
      await this.updateDeletionStatus(confirmationCode, 'failed');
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
   * Delete user projects
   */
  private static async deleteUserProjects(userId: string): Promise<void> {
    const db = getAdminDb();
    const projectsQuery = await db.collection('projects')
      .where('userId', '==', userId)
      .get();

    const batch = db.batch();
    projectsQuery.docs.forEach(doc => {
      batch.delete(doc.ref);
    });

    if (!projectsQuery.empty) {
      await batch.commit();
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
    facebookUserId: string, 
    confirmationCode: string, 
    userId: string
  ): Promise<void> {
    const db = getAdminDb();
    const deletionRequest: DataDeletionRequest = {
      userId,
      confirmationCode,
      requestedAt: new Date(),
      status: 'pending',
      facebookUserId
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

    return doc.data() as DataDeletionRequest;
  }
}


