/**
 * Datastore Limit Service
 * Manages page limits for Vertex AI Search datastores based on subscription plans
 */

import { getAdminDb, admin } from '@/lib/firebase-admin';
import { getSubscriptionLimits, getTrialPageLimit, SubscriptionPlan } from '@/lib/subscription-limits';
import { SubscriptionService } from './subscription-service';

const adminDb = getAdminDb();

export class DatastoreLimitService {
  /**
   * Get the page limit for a user based on their subscription plan
   * Returns the maximum number of pages that can be indexed in their datastore
   */
  static async getPageLimitForUser(userId: string): Promise<number> {
    try {
      // Get user's subscription
      const subscription = await SubscriptionService.getUserSubscription(userId);
      
      // If user is in trial, return trial limit
      if (subscription?.subscriptionStatus === 'trialing') {
        return getTrialPageLimit(); // 20 pages for trial
      }
      
      // Get plan-based limit
      const plan = subscription?.plan || 'starter';
      const limits = getSubscriptionLimits(plan as SubscriptionPlan);
      
      return limits.maxIndexedPages;
    } catch (error) {
      console.error('❌ Error getting page limit for user:', error);
      // Default to starter plan limit on error
      return getSubscriptionLimits('starter').maxIndexedPages;
    }
  }

  /**
   * Get the page limit for a workspace based on the owner's subscription
   */
  static async getPageLimitForWorkspace(workspaceId: string): Promise<number> {
    try {
      // Get workspace to find owner
      const workspaceRef = adminDb.collection('workspaces').doc(workspaceId);
      const workspaceDoc = await workspaceRef.get();
      
      if (!workspaceDoc.exists) {
        console.error('❌ Workspace not found:', workspaceId);
        return getSubscriptionLimits('starter').maxIndexedPages;
      }
      
      const workspace = workspaceDoc.data();
      const ownerId = workspace?.ownerId;
      
      if (!ownerId) {
        console.error('❌ Workspace has no owner:', workspaceId);
        return getSubscriptionLimits('starter').maxIndexedPages;
      }
      
      // Get page limit for owner
      return await this.getPageLimitForUser(ownerId);
    } catch (error) {
      console.error('❌ Error getting page limit for workspace:', error);
      return getSubscriptionLimits('starter').maxIndexedPages;
    }
  }

  /**
   * Update the page limit in Brand DNA when subscription changes
   */
  static async updateBrandDnaPageLimit(workspaceId: string, newPageLimit: number): Promise<void> {
    try {
      const brandDnaRef = adminDb.collection('brand_dna').doc(workspaceId);
      const brandDnaDoc = await brandDnaRef.get();
      
      if (!brandDnaDoc.exists) {
        console.log(`[DatastoreLimitService] Brand DNA not found for workspace ${workspaceId}, creating with page limit`);
        await brandDnaRef.set({
          workspaceId,
          brandIdentity: {
            pageLimit: newPageLimit,
          },
          updatedAt: admin.firestore.Timestamp.now(),
          createdAt: admin.firestore.Timestamp.now(),
        }, { merge: true });
      } else {
        await brandDnaRef.update({
          'brandIdentity.pageLimit': newPageLimit,
          updatedAt: admin.firestore.Timestamp.now(),
        });
      }
      
      console.log(`✅ Updated page limit for workspace ${workspaceId} to ${newPageLimit}`);
    } catch (error) {
      console.error('❌ Error updating Brand DNA page limit:', error);
      throw error;
    }
  }

  /**
   * Update the page limit in SearchConfig when subscription changes
   */
  static async updateSearchConfigPageLimit(workspaceId: string, newPageLimit: number): Promise<void> {
    try {
      const workspaceRef = adminDb.collection('workspaces').doc(workspaceId);
      const workspaceDoc = await workspaceRef.get();
      
      if (!workspaceDoc.exists) {
        console.log(`[DatastoreLimitService] Workspace not found: ${workspaceId}`);
        return;
      }
      
      const workspace = workspaceDoc.data();
      const searchConfig = workspace?.searchConfig;
      
      if (!searchConfig) {
        console.log(`[DatastoreLimitService] No search config found for workspace ${workspaceId}`);
        return;
      }
      
      // Update the page limit in search config
      await workspaceRef.update({
        'searchConfig.pageLimit': newPageLimit,
        updatedAt: admin.firestore.Timestamp.now(),
      });
      
      console.log(`✅ Updated search config page limit for workspace ${workspaceId} to ${newPageLimit}`);
    } catch (error) {
      console.error('❌ Error updating search config page limit:', error);
      throw error;
    }
  }

  /**
   * Update all page limits for a user when their subscription changes
   * This updates both Brand DNA and SearchConfig for all their workspaces
   */
  static async updatePageLimitsForUser(userId: string, newPlan: SubscriptionPlan, isTrialing: boolean = false): Promise<void> {
    try {
      // Calculate new page limit
      const newPageLimit = isTrialing 
        ? getTrialPageLimit() 
        : getSubscriptionLimits(newPlan).maxIndexedPages;
      
      console.log(`[DatastoreLimitService] Updating page limits for user ${userId} to ${newPageLimit} (plan: ${newPlan}, trial: ${isTrialing})`);
      
      // Get all workspaces owned by this user
      const workspacesSnapshot = await adminDb
        .collection('workspaces')
        .where('ownerId', '==', userId)
        .get();
      
      if (workspacesSnapshot.empty) {
        console.log(`[DatastoreLimitService] No workspaces found for user ${userId}`);
        return;
      }
      
      // Update page limit for each workspace
      const updatePromises = workspacesSnapshot.docs.map(async (doc) => {
        const workspaceId = doc.id;
        
        try {
          // Update Brand DNA page limit
          await this.updateBrandDnaPageLimit(workspaceId, newPageLimit);
          
          // Update SearchConfig page limit
          await this.updateSearchConfigPageLimit(workspaceId, newPageLimit);
        } catch (error) {
          console.error(`❌ Error updating limits for workspace ${workspaceId}:`, error);
        }
      });
      
      await Promise.all(updatePromises);
      
      console.log(`✅ Updated page limits for ${workspacesSnapshot.docs.length} workspace(s) of user ${userId}`);
    } catch (error) {
      console.error('❌ Error updating page limits for user:', error);
      throw error;
    }
  }

  /**
   * Enforce page limit when selecting pages for indexing
   * Returns the list of pages trimmed to the user's limit
   */
  static async enforcePageLimit(workspaceId: string, selectedPages: string[]): Promise<{
    allowedPages: string[];
    limitExceeded: boolean;
    pageLimit: number;
    requestedCount: number;
  }> {
    try {
      const pageLimit = await this.getPageLimitForWorkspace(workspaceId);
      const requestedCount = selectedPages.length;
      const limitExceeded = requestedCount > pageLimit;
      
      const allowedPages = limitExceeded 
        ? selectedPages.slice(0, pageLimit) 
        : selectedPages;
      
      if (limitExceeded) {
        console.log(
          `⚠️ Page limit exceeded for workspace ${workspaceId}. ` +
          `Requested: ${requestedCount}, Limit: ${pageLimit}, Allowed: ${allowedPages.length}`
        );
      }
      
      return {
        allowedPages,
        limitExceeded,
        pageLimit,
        requestedCount,
      };
    } catch (error) {
      console.error('❌ Error enforcing page limit:', error);
      // On error, return the original list but mark as not exceeded to prevent blocking
      return {
        allowedPages: selectedPages,
        limitExceeded: false,
        pageLimit: selectedPages.length,
        requestedCount: selectedPages.length,
      };
    }
  }

  /**
   * Check if a workspace can add more pages to their datastore
   */
  static async canAddMorePages(workspaceId: string, currentPageCount: number, pagesToAdd: number): Promise<{
    canAdd: boolean;
    pageLimit: number;
    currentCount: number;
    availableSlots: number;
    requestedCount: number;
  }> {
    try {
      const pageLimit = await this.getPageLimitForWorkspace(workspaceId);
      const availableSlots = Math.max(0, pageLimit - currentPageCount);
      const canAdd = (currentPageCount + pagesToAdd) <= pageLimit;
      
      return {
        canAdd,
        pageLimit,
        currentCount: currentPageCount,
        availableSlots,
        requestedCount: pagesToAdd,
      };
    } catch (error) {
      console.error('❌ Error checking if can add more pages:', error);
      // On error, allow the operation to prevent blocking
      return {
        canAdd: true,
        pageLimit: currentPageCount + pagesToAdd,
        currentCount: currentPageCount,
        availableSlots: pagesToAdd,
        requestedCount: pagesToAdd,
      };
    }
  }
}









