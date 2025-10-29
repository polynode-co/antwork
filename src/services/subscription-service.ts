import { db } from '@/lib/firebase';
import { 
  doc, 
  getDoc, 
  updateDoc
} from 'firebase/firestore';
import Stripe from 'stripe';

export interface UserSubscription {
  userId: string;
  stripeCustomerId: string;
  subscriptionId: string;
  subscriptionStatus: 'active' | 'canceled' | 'incomplete' | 'incomplete_expired' | 'past_due' | 'trialing' | 'unpaid';
  plan: 'starter' | 'growth' | 'business' | 'agency' | 'free';
  currentPeriodStart?: Date;
  currentPeriodEnd?: Date;
  trialEnd?: Date;
  cancelAtPeriodEnd?: boolean;
}

export interface SubscriptionLimits {
  maxWorkspaces: number;
  maxSocialAccounts: number;
  maxScheduledPosts: number | null; // null means unlimited
  maxAICredits: number;
  maxWorkspaceMembers?: number;
  hasAdvancedAnalytics: boolean;
  hasPrioritySupport: boolean;
  hasWhiteLabelReports: boolean;
  hasCustomIntegrations: boolean;
}

export class SubscriptionService {
  private static COLLECTION_NAME = 'users';

  /**
   * Save or update subscription data in Firestore
   */
  static async saveSubscription(userId: string, subscriptionData: Partial<UserSubscription>): Promise<void> {
    try {
      const userRef = doc(db, this.COLLECTION_NAME, userId);
      
      // Update the user document with subscription data
      const updateData: Record<string, unknown> = {
        stripeCustomerId: subscriptionData.stripeCustomerId,
        subscriptionId: subscriptionData.subscriptionId,
        subscriptionStatus: subscriptionData.subscriptionStatus,
        plan: subscriptionData.plan,
      };

      // Add optional fields if they exist
      if (subscriptionData.currentPeriodStart) {
        updateData.currentPeriodStart = subscriptionData.currentPeriodStart;
      }
      if (subscriptionData.currentPeriodEnd) {
        updateData.currentPeriodEnd = subscriptionData.currentPeriodEnd;
      }
      if (subscriptionData.trialEnd) {
        updateData.trialEnd = subscriptionData.trialEnd;
      }
      if (subscriptionData.cancelAtPeriodEnd !== undefined) {
        updateData.cancelAtPeriodEnd = subscriptionData.cancelAtPeriodEnd;
      }

      await updateDoc(userRef, updateData);

      console.log('✅ Subscription data saved to user document for user:', userId);
    } catch (error) {
      console.error('❌ Error saving subscription to user document:', error);
      throw error;
    }
  }

  /**
   * Get user subscription data from Firestore
   */
  static async getUserSubscription(userId: string): Promise<UserSubscription | null> {
    try {
      const userRef = doc(db, this.COLLECTION_NAME, userId);
      const userDoc = await getDoc(userRef);

      if (userDoc.exists()) {
        const data = userDoc.data() as Record<string, unknown>;
        
        // Check if user has subscription data
        if ((data.stripeCustomerId as string) || (data.subscriptionId as string) || (data.plan as string)) {
          const subscription = {
            userId,
            stripeCustomerId: (data.stripeCustomerId as string) || null,
            subscriptionId: (data.subscriptionId as string) || null,
            subscriptionStatus: (data.subscriptionStatus as UserSubscription['subscriptionStatus']) || 'active',
            plan: (data.plan as UserSubscription['plan']) || 'free',
            currentPeriodStart: data.currentPeriodStart && typeof (data.currentPeriodStart as { toDate?: () => Date }).toDate === 'function'
              ? (data.currentPeriodStart as { toDate: () => Date }).toDate()
              : undefined,
            currentPeriodEnd: data.currentPeriodEnd && typeof (data.currentPeriodEnd as { toDate?: () => Date }).toDate === 'function'
              ? (data.currentPeriodEnd as { toDate: () => Date }).toDate()
              : undefined,
            trialEnd: data.trialEnd && typeof (data.trialEnd as { toDate?: () => Date }).toDate === 'function'
              ? (data.trialEnd as { toDate: () => Date }).toDate()
              : undefined,
            cancelAtPeriodEnd: data.cancelAtPeriodEnd as boolean || false,
          } as UserSubscription;
          
          console.log('🔍 Found subscription data:', subscription);
          return subscription;
        }
        
        console.log('⚠️ No subscription data found for user:', userId);
      }

      return null;
    } catch (error) {
      console.error('❌ Error getting user subscription from Firestore:', error);
      throw error;
    }
  }

  /**
   * Update subscription status
   */
  static async updateSubscriptionStatus(
    userId: string, 
    status: UserSubscription['subscriptionStatus'],
    additionalData?: Partial<UserSubscription>
  ): Promise<void> {
    try {
      const userRef = doc(db, this.COLLECTION_NAME, userId);
      
      const updateData: {
        subscriptionStatus: UserSubscription['subscriptionStatus'];
        plan?: UserSubscription['plan'];
        stripeCustomerId?: string;
        subscriptionId?: string;
      } = {
        subscriptionStatus: status,
      };

      // Add additional subscription data if provided
      if (additionalData?.plan) {
        updateData.plan = additionalData.plan;
      }
      if (additionalData?.stripeCustomerId) {
        updateData.stripeCustomerId = additionalData.stripeCustomerId;
      }
      if (additionalData?.subscriptionId) {
        updateData.subscriptionId = additionalData.subscriptionId;
      }

      await updateDoc(userRef, updateData);

      console.log('✅ Subscription status updated for user:', userId, 'Status:', status);
    } catch (error) {
      console.error('❌ Error updating subscription status:', error);
      throw error;
    }
  }

  /**
   * Check if user can access a specific workspace stage
   * DEVELOPMENT MODE: All stages are accessible without subscription
   */
  static canAccessStage(): boolean {
    // DEVELOPMENT MODE: Allow access to all stages
    return true;
  }

  /**
   * Get subscription limits based on plan
   */
  static getSubscriptionLimits(plan: UserSubscription['plan']): SubscriptionLimits {
    switch (plan) {
      case 'growth':
        return {
          maxWorkspaces: 5,
          maxSocialAccounts: 15,
          maxScheduledPosts: 300,
          maxAICredits: 10000,
          maxWorkspaceMembers: 5,
          hasAdvancedAnalytics: true,
          hasPrioritySupport: true,
          hasWhiteLabelReports: false,
          hasCustomIntegrations: false,
        };
      case 'business':
        return {
          maxWorkspaces: 50,
          maxSocialAccounts: 100,
          maxScheduledPosts: null, // unlimited
          maxAICredits: 50000,
          maxWorkspaceMembers: 20,
          hasAdvancedAnalytics: true,
          hasPrioritySupport: true,
          hasWhiteLabelReports: false,
          hasCustomIntegrations: true,
        };
      case 'agency':
        return {
          maxWorkspaces: 100,
          maxSocialAccounts: 500,
          maxScheduledPosts: null, // unlimited
          maxAICredits: 100000,
          maxWorkspaceMembers: 20,
          hasAdvancedAnalytics: true,
          hasPrioritySupport: true,
          hasWhiteLabelReports: true,
          hasCustomIntegrations: true,
        };
      case 'starter':
        return {
          maxWorkspaces: 1,
          maxSocialAccounts: 5,
          maxScheduledPosts: 50,
          maxAICredits: 2500,
          hasAdvancedAnalytics: false,
          hasPrioritySupport: false,
          hasWhiteLabelReports: false,
          hasCustomIntegrations: false,
        };
      case 'free':
      default:
        return {
          maxWorkspaces: 1, // Free users can have 1 workspace
          maxSocialAccounts: 0,
          maxScheduledPosts: 0,
          maxAICredits: 0,
          hasAdvancedAnalytics: false,
          hasPrioritySupport: false,
          hasWhiteLabelReports: false,
          hasCustomIntegrations: false,
        };
    }
  }

  /**
   * Check if user has access to a specific feature
   */
  static async hasAccess(userId: string, feature: keyof SubscriptionLimits): Promise<boolean> {
    try {
      const subscription = await this.getUserSubscription(userId);
      
      if (!subscription || subscription.subscriptionStatus !== 'active') {
        return false;
      }

      const limits = this.getSubscriptionLimits(subscription.plan);
      return limits[feature] === true || (typeof limits[feature] === 'number' && limits[feature] > 0);
    } catch (error) {
      console.error('❌ Error checking user access:', error);
      return false;
    }
  }

  /**
   * Check if user can create more workspaces
   */
  static async canCreateWorkspace(): Promise<boolean> {
    // DEVELOPMENT MODE: Allow unlimited workspaces
    return true;
  }

  /**
   * Get user's current subscription plan
   */
  static async getCurrentPlan(userId: string): Promise<UserSubscription['plan']> {
    try {
      const subscription = await this.getUserSubscription(userId);
      return subscription?.plan || 'free';
    } catch (error) {
      console.error('❌ Error getting current plan:', error);
      return 'free';
    }
  }

  /**
   * Clear all subscription data for a user (used when customer is deleted from Stripe)
   */
  static async clearSubscriptionData(userId: string): Promise<void> {
    try {
      const userRef = doc(db, this.COLLECTION_NAME, userId);
      
      await updateDoc(userRef, {
        stripeCustomerId: null,
        subscriptionId: null,
        subscriptionStatus: 'canceled',
        plan: 'free',
      });

      console.log('✅ Subscription data cleared for user:', userId);
    } catch (error) {
      console.error('❌ Error clearing subscription data:', error);
      throw error;
    }
  }

  /**
   * Convert Stripe subscription to Firestore format
   */
  static convertStripeSubscription(
    userId: string,
    stripeCustomer: Stripe.Customer | Stripe.Response<Stripe.Customer | Stripe.DeletedCustomer>,
    stripeSubscription: Stripe.Subscription
  ): UserSubscription {
    // Get the price ID from the subscription items
    const priceId = stripeSubscription.items?.data?.[0]?.price?.id;
    
    if (!priceId) {
      console.error('❌ No price ID found in subscription:', stripeSubscription.id);
      console.error('❌ Subscription items:', stripeSubscription.items);
      throw new Error('No price ID found in subscription');
    }
    
    console.log('🔍 Converting subscription with price ID:', priceId);

    const subscription = stripeSubscription as unknown as {
      id: string;
      status: string;
      current_period_start?: number;
      current_period_end?: number;
      trial_end?: number;
      cancel_at_period_end?: boolean;
    };

    return {
      userId,
      stripeCustomerId: stripeCustomer.id,
      subscriptionId: subscription.id,
      subscriptionStatus: subscription.status as UserSubscription['subscriptionStatus'],
      plan: this.mapStripePriceToPlan(priceId),
      currentPeriodStart: typeof subscription.current_period_start === 'number' ? new Date(subscription.current_period_start * 1000) : undefined,
      currentPeriodEnd: typeof subscription.current_period_end === 'number' ? new Date(subscription.current_period_end * 1000) : undefined,
      trialEnd: typeof subscription.trial_end === 'number' ? new Date(subscription.trial_end * 1000) : undefined,
      cancelAtPeriodEnd: Boolean(subscription.cancel_at_period_end),
    };
  }

  /**
   * Map Stripe price ID to subscription plan
   */
  static mapStripePriceToPlan(priceId: string): UserSubscription['plan'] {
    // Map based on your actual price IDs from stripe-service.ts
    const starterPrices = [
      'price_1SNXfQAwJiqMayH6ouSBRCQz', // Starter Monthly
      'price_1SNXfQAwJiqMayH6KyKYYIxZ',  // Starter Yearly
    ];
    
    const growthPrices = [
      'price_1SNXfRAwJiqMayH6Hdy0Khec', // Growth Monthly
      'price_1SNXfRAwJiqMayH6tpVRCrqG', // Growth Yearly
    ];

    const businessPrices = [
      'price_1SNXfSAwJiqMayH6NXUDDBD7', // Business Monthly
      'price_1SNXfSAwJiqMayH6OxEjRCha', // Business Yearly
    ];

    const agencyPrices = [
      'price_1SNXfTAwJiqMayH6zSOr9Kav', // Agency Monthly
      'price_1SNXfTAwJiqMayH6UnxNmRNX', // Agency Yearly
    ];

    console.log('🔍 Mapping price ID to plan:', priceId);
    
    if (starterPrices.includes(priceId)) {
      console.log('✅ Mapped to starter plan');
      return 'starter';
    } else if (growthPrices.includes(priceId)) {
      console.log('✅ Mapped to growth plan');
      return 'growth';
    } else if (businessPrices.includes(priceId)) {
      console.log('✅ Mapped to business plan');
      return 'business';
    } else if (agencyPrices.includes(priceId)) {
      console.log('✅ Mapped to agency plan');
      return 'agency';
    }

    console.log('⚠️ Price ID not recognized, defaulting to free:', priceId);
    return 'free';
  }

  /**
   * Check if user has any active subscriptions
   */
  static async hasActiveSubscription(userId: string): Promise<boolean> {
    try {
      const subscription = await this.getUserSubscription(userId);
      return subscription ? ['active', 'trialing'].includes(subscription.subscriptionStatus) : false;
    } catch (error) {
      console.error('❌ Error checking active subscription:', error);
      return false;
    }
  }

  /**
   * Check if user is currently in trial period
   */
  static async isInTrial(userId: string): Promise<boolean> {
    try {
      const userRef = doc(db, this.COLLECTION_NAME, userId);
      const userDoc = await getDoc(userRef);

      if (userDoc.exists()) {
        const data = userDoc.data();
        const trialEndDate = data.trialEndDate;
        
        if (!trialEndDate) return false;

        const trialEnd = typeof trialEndDate === 'object' && typeof (trialEndDate as { toDate?: () => Date }).toDate === 'function'
          ? (trialEndDate as { toDate: () => Date }).toDate()
          : new Date(trialEndDate);
        
        return new Date() < trialEnd;
      }
      
      return false;
    } catch (error) {
      console.error('❌ Error checking trial status:', error);
      return false;
    }
  }

  /**
   * Check if user has access to platform (either in trial or has active subscription)
   */
  static async hasPlatformAccess(userId: string): Promise<boolean> {
    try {
      const [hasActiveSubscription, isInTrial] = await Promise.all([
        this.hasActiveSubscription(userId),
        this.isInTrial(userId),
      ]);

      return hasActiveSubscription || isInTrial;
    } catch (error) {
      console.error('❌ Error checking platform access:', error);
      return false;
    }
  }

  /**
   * Get days remaining in trial
   */
  static async getTrialDaysRemaining(userId: string): Promise<number> {
    try {
      const userRef = doc(db, this.COLLECTION_NAME, userId);
      const userDoc = await getDoc(userRef);

      if (userDoc.exists()) {
        const data = userDoc.data();
        const trialEndDate = data.trialEndDate;
        
        if (!trialEndDate) return 0;

        const trialEnd = typeof trialEndDate === 'object' && typeof (trialEndDate as { toDate?: () => Date }).toDate === 'function'
          ? (trialEndDate as { toDate: () => Date }).toDate()
          : new Date(trialEndDate);
        
        const now = new Date();
        const daysRemaining = Math.ceil((trialEnd.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
        
        return Math.max(0, daysRemaining);
      }
      
      return 0;
    } catch (error) {
      console.error('❌ Error getting trial days remaining:', error);
      return 0;
    }
  }

  /**
   * Get subscription plan name from price ID
   */
  static getPlanNameFromPriceId(priceId: string): string {
    const starterPrices = [
      'price_1SNXfQAwJiqMayH6ouSBRCQz', // Starter Monthly
      'price_1SNXfQAwJiqMayH6KyKYYIxZ',  // Starter Yearly
    ];
    
    const growthPrices = [
      'price_1SNXfRAwJiqMayH6Hdy0Khec', // Growth Monthly
      'price_1SNXfRAwJiqMayH6tpVRCrqG', // Growth Yearly
    ];

    const businessPrices = [
      'price_1SNXfSAwJiqMayH6NXUDDBD7', // Business Monthly
      'price_1SNXfSAwJiqMayH6OxEjRCha', // Business Yearly
    ];

    const agencyPrices = [
      'price_1SNXfTAwJiqMayH6zSOr9Kav', // Agency Monthly
      'price_1SNXfTAwJiqMayH6UnxNmRNX', // Agency Yearly
    ];

    if (starterPrices.includes(priceId)) {
      return 'Starter';
    } else if (growthPrices.includes(priceId)) {
      return 'Growth';
    } else if (businessPrices.includes(priceId)) {
      return 'Business';
    } else if (agencyPrices.includes(priceId)) {
      return 'Agency';
    }

    return 'Unknown';
  }

  /**
   * Increment AI credits used for a user
   */
  static async incrementAICredits(userId: string, creditsUsed: number): Promise<void> {
    try {
      const userRef = doc(db, this.COLLECTION_NAME, userId);
      const userDoc = await getDoc(userRef);

      if (!userDoc.exists()) {
        console.error('❌ User not found:', userId);
        return;
      }

      const userData = userDoc.data();
      const currentCreditsUsed = (userData?.aiCreditsUsed as number) || 0;
      const newCreditsUsed = currentCreditsUsed + creditsUsed;

      await updateDoc(userRef, {
        aiCreditsUsed: newCreditsUsed,
      });

      console.log('✅ AI credits incremented for user:', userId, 'New total:', newCreditsUsed);
    } catch (error) {
      console.error('❌ Error incrementing AI credits:', error);
      throw error;
    }
  }

  /**
   * Get AI credits remaining for a user
   */
  static async getAICreditsRemaining(userId: string): Promise<number> {
    try {
      const subscription = await this.getUserSubscription(userId);
      const plan = subscription?.plan || 'free';
      const limits = this.getSubscriptionLimits(plan);

      const userRef = doc(db, this.COLLECTION_NAME, userId);
      const userDoc = await getDoc(userRef);

      if (!userDoc.exists()) {
        return limits.maxAICredits;
      }

      const userData = userDoc.data();
      const creditsUsed = (userData?.aiCreditsUsed as number) || 0;

      return Math.max(0, limits.maxAICredits - creditsUsed);
    } catch (error) {
      console.error('❌ Error getting AI credits remaining:', error);
      return 0;
    }
  }

  /**
   * Check if user has sufficient AI credits
   */
  static async hasAICredits(userId: string, requiredCredits: number): Promise<boolean> {
    try {
      const remaining = await this.getAICreditsRemaining(userId);
      return remaining >= requiredCredits;
    } catch (error) {
      console.error('❌ Error checking AI credits:', error);
      return false;
    }
  }

  /**
   * Reset AI credits used (typically done at billing cycle renewal)
   */
  static async resetAICredits(userId: string): Promise<void> {
    try {
      const userRef = doc(db, this.COLLECTION_NAME, userId);
      await updateDoc(userRef, {
        aiCreditsUsed: 0,
      });

      console.log('✅ AI credits reset for user:', userId);
    } catch (error) {
      console.error('❌ Error resetting AI credits:', error);
      throw error;
    }
  }
} 