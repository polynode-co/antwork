import { getAdminDb, getAdminAuth, admin } from '@/lib/firebase-admin';
import Stripe from 'stripe';
import { ACTIVE_PLAN, getPlanFromPriceId, getPlanFromProductId } from '@/lib/stripe-price-ids';
import { getSubscriptionLimits as getSubscriptionLimitsUtil, SubscriptionPlan } from '@/lib/subscription-limits';
import { validateStripeCustomerId, validateStripeSubscriptionId } from '@/lib/stripe-helpers';
import { resolveEntitledPlan } from '@/lib/plan-limits';
import { reportServerError } from '@/lib/server-error-reporting';

const adminDb = getAdminDb();

export interface UserSubscription {
  userId: string;
  stripeCustomerId: string;
  subscriptionId: string;
  subscriptionStatus: 'active' | 'canceled' | 'incomplete' | 'incomplete_expired' | 'past_due' | 'trialing' | 'unpaid';
  plan: 'free' | 'pro';
  currentPeriodStart?: Date;
  currentPeriodEnd?: Date;
  trialEnd?: Date;
  cancelAtPeriodEnd?: boolean;
}

export interface SubscriptionLimits {
  maxSocialAccounts: number | null; // null means unlimited
  maxScheduledPosts: number | null; // null means unlimited
}

export class SubscriptionService {
  private static COLLECTION_NAME = 'users';

  /**
   * Best-effort throttle stamp, recording that we just checked Stripe.
   *
   * Deliberately `update`, never `set(..., { merge: true })`. Set-with-merge
   * CREATES the document when it is absent, and a `users/{uid}` doc containing
   * nothing but `lastStripeCheckAt` was enough to make `createUserProfile`
   * believe the user already existed — which silently skipped the acquisition
   * attribution write and the `sign_up` event on every web signup. On
   * 2026-08-01 this write beat the auth handler by 449ms and cost a signup its attribution.
   *
   * If there is no user document yet there is nothing to throttle, so a
   * NOT_FOUND here is the correct outcome and is swallowed.
   */
  private static async stampStripeCheck(
    userRef: admin.firestore.DocumentReference
  ): Promise<void> {
    try {
      await userRef.update({ lastStripeCheckAt: admin.firestore.Timestamp.now() });
    } catch {
      // error-reporting: log-only — no document yet, or a lost race. Both are
      // fine; this is only a throttle.
    }
  }

  /**
   * Save or update subscription data in Firestore
   * Uses Admin SDK for server-side operations (bypasses security rules)
   * Uses set with merge to create document if it doesn't exist (handles race condition during signup)
   */
  static async saveSubscription(userId: string, subscriptionData: Partial<UserSubscription>): Promise<void> {
    try {
      // Validate customer ID format before saving
      if (subscriptionData.stripeCustomerId) {
        const validatedCustomerId = validateStripeCustomerId(subscriptionData.stripeCustomerId);
        if (!validatedCustomerId) {
          throw new Error(`Invalid Stripe customer ID format: ${subscriptionData.stripeCustomerId}`);
        }
        subscriptionData.stripeCustomerId = validatedCustomerId;
      }

      // Validate subscription ID format before saving
      if (subscriptionData.subscriptionId) {
        const validatedSubscriptionId = validateStripeSubscriptionId(subscriptionData.subscriptionId);
        if (!validatedSubscriptionId) {
          throw new Error(`Invalid Stripe subscription ID format: ${subscriptionData.subscriptionId}`);
        }
        subscriptionData.subscriptionId = validatedSubscriptionId;
      }

      const userRef = adminDb.collection(this.COLLECTION_NAME).doc(userId);
      
      // Prepare subscription data (use set with merge to handle missing documents)
      const now = admin.firestore.Timestamp.now();
      const subscriptionUpdateData: Record<string, unknown> = {
        uid: userId, // Ensure uid is set when creating new document
        stripeCustomerId: subscriptionData.stripeCustomerId,
        subscriptionId: subscriptionData.subscriptionId,
        subscriptionStatus: subscriptionData.subscriptionStatus,
        plan: subscriptionData.plan,
        updatedAt: now,
        lastSyncedAt: now, // Track when subscription was last synced from Stripe
      };

      // Add optional fields if they exist (convert Date to Firestore Timestamp)
      if (subscriptionData.currentPeriodStart) {
        subscriptionUpdateData.currentPeriodStart = admin.firestore.Timestamp.fromDate(subscriptionData.currentPeriodStart);
      }
      if (subscriptionData.currentPeriodEnd) {
        subscriptionUpdateData.currentPeriodEnd = admin.firestore.Timestamp.fromDate(subscriptionData.currentPeriodEnd);
      }
      if (subscriptionData.trialEnd) {
        subscriptionUpdateData.trialEnd = admin.firestore.Timestamp.fromDate(subscriptionData.trialEnd);
      }
      if (subscriptionData.cancelAtPeriodEnd !== undefined) {
        subscriptionUpdateData.cancelAtPeriodEnd = subscriptionData.cancelAtPeriodEnd;
      }

      // Use set with merge to create document if it doesn't exist, or update if it does
      // This handles the race condition where webhook fires before user document is created
      await userRef.set(subscriptionUpdateData, { merge: true });

    } catch (error) {
      console.error('❌ Error saving subscription to user document:', error);
      throw error;
    }
  }

  /**
   * Get user subscription data from Firestore
   * Uses Admin SDK for server-side operations (bypasses security rules)
   */
  static async getUserSubscription(userId: string): Promise<UserSubscription | null> {
    try {
      const userRef = adminDb.collection(this.COLLECTION_NAME).doc(userId);
      const userDoc = await userRef.get();

      if (userDoc.exists) {
        const data = userDoc.data() as Record<string, unknown>;
        
        // Helper to convert Firestore Timestamp to Date
        const toDate = (timestamp: unknown): Date | undefined => {
          if (!timestamp) return undefined;
          if (timestamp instanceof admin.firestore.Timestamp) {
            return timestamp.toDate();
          }
          if (typeof timestamp === 'object' && timestamp !== null && 'toDate' in timestamp) {
            return (timestamp as { toDate: () => Date }).toDate();
          }
          return undefined;
        };
        
        // Only return subscription if critical fields are present
        // This prevents returning invalid subscription data when only plan is set
        const stripeCustomerId = data.stripeCustomerId as string | undefined;
        const subscriptionId = data.subscriptionId as string | undefined;
        const subscriptionStatus = data.subscriptionStatus as UserSubscription['subscriptionStatus'] | undefined;
        const plan = data.plan as UserSubscription['plan'] | undefined;
        
        // Free plan users have no Stripe subscription — return directly
        if (plan === 'free' && subscriptionStatus === 'active') {
          return {
            userId,
            stripeCustomerId: stripeCustomerId || '',
            subscriptionId: '',
            subscriptionStatus: 'active',
            plan: 'free',
            cancelAtPeriodEnd: false,
          } as UserSubscription;
        }

        // Paid plans: require at least subscriptionId OR stripeCustomerId
        if ((subscriptionId || stripeCustomerId) && subscriptionStatus && plan) {
          // Validate stripeCustomerId format using centralized helper
          const validatedCustomerId = validateStripeCustomerId(stripeCustomerId);
          if (stripeCustomerId && !validatedCustomerId) {
            console.warn(`⚠️ Invalid stripeCustomerId for user ${userId}: ${stripeCustomerId}`);
            return null;
          }

          const subscription = {
            userId,
            stripeCustomerId: stripeCustomerId || '',
            subscriptionId: subscriptionId || '',
            subscriptionStatus: subscriptionStatus,
            plan: plan,
            currentPeriodStart: toDate(data.currentPeriodStart),
            currentPeriodEnd: toDate(data.currentPeriodEnd),
            trialEnd: toDate(data.trialEnd),
            cancelAtPeriodEnd: data.cancelAtPeriodEnd as boolean || false,
          } as UserSubscription;
          
          return subscription;
        }
      }

      return null;
    } catch (error) {
      console.error('❌ Error getting user subscription from Firestore:', error);
      throw error;
    }
  }

  /**
   * Sync subscription from Stripe to Firestore (auto-recovery).
   * Looks up an active/trialing subscription in Stripe and writes it to Firestore.
   * Used as a fallback when Firestore data is missing or stale.
   *
   * Throttled: skips re-checks within 60 seconds to avoid hammering Stripe API.
   */
  static async syncSubscriptionFromStripe(userId: string): Promise<UserSubscription | null> {
    try {
      if (!process.env.STRIPE_SECRET_KEY) {
        console.warn('[syncSubscriptionFromStripe] STRIPE_SECRET_KEY not configured');
        return null;
      }

      const userRef = adminDb.collection(this.COLLECTION_NAME).doc(userId);
      const userDoc = await userRef.get();
      const userData = userDoc.exists ? userDoc.data() : null;

      // Free plan users have no Stripe subscription — skip sync
      if (userData?.plan === 'free' && userData?.subscriptionStatus === 'active') {
        return null;
      }

      // Throttle: skip if checked within last 60 seconds
      const lastCheck = userData?.lastStripeCheckAt;
      if (lastCheck) {
        let lastCheckDate: Date | null = null;
        if (lastCheck instanceof admin.firestore.Timestamp) {
          lastCheckDate = lastCheck.toDate();
        } else if (typeof lastCheck === 'object' && lastCheck !== null && 'toDate' in lastCheck) {
          lastCheckDate = (lastCheck as { toDate: () => Date }).toDate();
        }
        if (lastCheckDate) {
          const secondsSinceCheck = (Date.now() - lastCheckDate.getTime()) / 1000;
          if (secondsSinceCheck < 60) {
            return null;
          }
        }
      }

      const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
        apiVersion: '2025-08-27.basil',
      });

      // Step 1: Find Stripe customer ID
      let stripeCustomerId: string | null = userData?.stripeCustomerId as string | null || null;

      // Step 2: If no customer ID in Firestore, search by metadata
      if (!stripeCustomerId) {
        const customersByMetadata = await stripe.customers.search({
          query: `metadata['firebase_uid']:'${userId}'`,
          limit: 1,
        });
        if (customersByMetadata.data.length > 0) {
          stripeCustomerId = customersByMetadata.data[0].id;
        }
      }

      // Step 3: If still not found, search by email via Firebase Auth
      if (!stripeCustomerId) {
        try {
          const authUser = await getAdminAuth().getUser(userId);
          if (authUser.email) {
            const customersByEmail = await stripe.customers.search({
              query: `email:'${authUser.email}'`,
              limit: 1,
            });
            if (customersByEmail.data.length > 0) {
              stripeCustomerId = customersByEmail.data[0].id;
            }
          }
        } catch (authError) {
          // error-reporting: log-only — one of several ways to find a customer;
          // the search below still runs.
          console.warn(`[syncSubscriptionFromStripe] Could not look up Firebase Auth user ${userId}:`, authError);
        }
      }

      // No customer found at all — record the check time and bail
      if (!stripeCustomerId) {
        await this.stampStripeCheck(userRef);
        return null;
      }

      // Step 4: List active or trialing subscriptions for this customer
      const [activeList, trialingList] = await Promise.all([
        stripe.subscriptions.list({ customer: stripeCustomerId, status: 'active', limit: 10 }),
        stripe.subscriptions.list({ customer: stripeCustomerId, status: 'trialing', limit: 10 }),
      ]);

      const allSubscriptions = [...activeList.data, ...trialingList.data];

      if (allSubscriptions.length === 0) {
        // No active subscriptions — record check time
        await this.stampStripeCheck(userRef);
        return null;
      }

      // Pick the most recently created subscription
      allSubscriptions.sort((a, b) => b.created - a.created);
      const stripeSubscription = allSubscriptions[0];

      // Step 5: Retrieve the full customer object for convertStripeSubscription
      const stripeCustomer = await stripe.customers.retrieve(stripeCustomerId);
      if (stripeCustomer.deleted) {
        await this.stampStripeCheck(userRef);
        return null;
      }

      // Step 6: Convert and save
      const subscription = await this.convertStripeSubscription(userId, stripeCustomer, stripeSubscription);
      await this.saveSubscription(userId, subscription);

      console.log(`[syncSubscriptionFromStripe] Recovered subscription for user ${userId}: ${subscription.subscriptionId} (${subscription.subscriptionStatus})`);
      return subscription;
    } catch (error) {
      await reportServerError(error, 'subscription.sync_from_stripe', { distinctId: userId })
      // Record check time even on error to avoid rapid retries
      // stampStripeCheck swallows its own failures
      await this.stampStripeCheck(adminDb.collection(this.COLLECTION_NAME).doc(userId));
      return null;
    }
  }

  /**
   * Update subscription status
   * Uses Admin SDK for server-side operations (bypasses security rules)
   * Uses set with merge to create document if it doesn't exist (handles race condition during signup)
   */
  static async updateSubscriptionStatus(
    userId: string, 
    status: UserSubscription['subscriptionStatus'],
    additionalData?: Partial<UserSubscription>
  ): Promise<void> {
    try {
      const userRef = adminDb.collection(this.COLLECTION_NAME).doc(userId);
      
      const now = admin.firestore.Timestamp.now();
      const updateData: Record<string, unknown> = {
        uid: userId, // Ensure uid is set when creating new document
        subscriptionStatus: status,
        updatedAt: now,
        lastSyncedAt: now, // Track when subscription was last synced from Stripe
      };

      // Add additional subscription data if provided
      if (additionalData?.plan) {
        updateData.plan = additionalData.plan;
      }
      if (additionalData?.stripeCustomerId) {
        // Validate customer ID format before saving
        const validatedCustomerId = validateStripeCustomerId(additionalData.stripeCustomerId);
        if (!validatedCustomerId) {
          throw new Error(`Invalid Stripe customer ID format: ${additionalData.stripeCustomerId}`);
        }
        updateData.stripeCustomerId = validatedCustomerId;
      }
      if (additionalData?.subscriptionId) {
        // Validate subscription ID format before saving
        const validatedSubscriptionId = validateStripeSubscriptionId(additionalData.subscriptionId);
        if (!validatedSubscriptionId) {
          throw new Error(`Invalid Stripe subscription ID format: ${additionalData.subscriptionId}`);
        }
        updateData.subscriptionId = validatedSubscriptionId;
      }
      if (additionalData?.currentPeriodStart) {
        // Handle Date objects, Timestamps, or date-like objects
        if (additionalData.currentPeriodStart instanceof admin.firestore.Timestamp) {
          updateData.currentPeriodStart = additionalData.currentPeriodStart;
        } else if (additionalData.currentPeriodStart instanceof Date) {
          updateData.currentPeriodStart = admin.firestore.Timestamp.fromDate(additionalData.currentPeriodStart);
        } else if (typeof additionalData.currentPeriodStart === 'object' && 'getTime' in additionalData.currentPeriodStart) {
          // Handle date-like objects that might not pass instanceof check
          updateData.currentPeriodStart = admin.firestore.Timestamp.fromMillis(
            (additionalData.currentPeriodStart as Date).getTime()
          );
        } else {
          console.warn(`[SubscriptionService] Unhandled currentPeriodStart type:`, typeof additionalData.currentPeriodStart, additionalData.currentPeriodStart);
        }
      }
      if (additionalData?.currentPeriodEnd) {
        // Handle Date objects, Timestamps, or date-like objects
        if (additionalData.currentPeriodEnd instanceof admin.firestore.Timestamp) {
          updateData.currentPeriodEnd = additionalData.currentPeriodEnd;
        } else if (additionalData.currentPeriodEnd instanceof Date) {
          updateData.currentPeriodEnd = admin.firestore.Timestamp.fromDate(additionalData.currentPeriodEnd);
        } else if (typeof additionalData.currentPeriodEnd === 'object' && 'getTime' in additionalData.currentPeriodEnd) {
          // Handle date-like objects that might not pass instanceof check
          updateData.currentPeriodEnd = admin.firestore.Timestamp.fromMillis(
            (additionalData.currentPeriodEnd as Date).getTime()
          );
        } else {
          console.warn(`[SubscriptionService] Unhandled currentPeriodEnd type:`, typeof additionalData.currentPeriodEnd, additionalData.currentPeriodEnd);
        }
      }
      
      // Handle subscriptionPastDueSince for grace period tracking
      if ('subscriptionPastDueSince' in (additionalData || {})) {
        const pastDueSince = (additionalData as { subscriptionPastDueSince?: Date | null })?.subscriptionPastDueSince;
        if (pastDueSince === null) {
          // Explicitly delete the field when cleared
          updateData.subscriptionPastDueSince = admin.firestore.FieldValue.delete();
        } else if (pastDueSince instanceof Date) {
          updateData.subscriptionPastDueSince = admin.firestore.Timestamp.fromDate(pastDueSince);
        }
      }

      // Use set with merge to create document if it doesn't exist, or update if it does
      // This handles the race condition where webhook fires before user document is created
      await userRef.set(updateData, { merge: true });

    } catch (error) {
      console.error('❌ Error updating subscription status:', error);
      throw error;
    }
  }

  /**
   * Downgrade a user to the free plan (e.g. after subscription cancellation).
   * Clears Stripe subscription fields and sets plan to free with active status.
   */
  static async downgradeToFreePlan(userId: string): Promise<void> {
    const userRef = adminDb.collection(this.COLLECTION_NAME).doc(userId);
    const now = admin.firestore.Timestamp.now();
    await userRef.set({
      plan: 'free',
      subscriptionStatus: 'active',
      subscriptionId: null,
      cancelAtPeriodEnd: false,
      currentPeriodStart: null,
      currentPeriodEnd: null,
      trialEnd: null,
      updatedAt: now,
      lastSyncedAt: now,
    }, { merge: true });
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
   * Delegates to client-safe utility function
   */
  static getSubscriptionLimits(plan: UserSubscription['plan']): SubscriptionLimits {
    return getSubscriptionLimitsUtil(plan as SubscriptionPlan);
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
      const value = limits[feature];
      if (value === null) return true; // null means unlimited
      return typeof value === 'number' ? value > 0 : false;
    } catch (error) {
      // Reported. A Firestore or Stripe failure here does not surface to the
      // user as an error — it silently returns a different entitlement answer,
      // so someone quietly gains or loses access and nothing anywhere says so.
      // That is precisely "a line of our code someone would change".
      await reportServerError(error, 'subscription.has_access', { distinctId: userId })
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
      return subscription?.plan || 'pro'; // Default to paid tier
    } catch (error) {
      // Reported: the fallback GRANTS the paid tier, so a Firestore blip hands
      // out entitlements for free and leaves no trace that it happened.
      await reportServerError(error, 'subscription.get_current_plan', { distinctId: userId })
      return 'pro'; // Default to paid tier
    }
  }

  /**
   * Get user's effective plan
   *
   * Trial users get their chosen plan's limits, so `trialing` counts as entitled
   * alongside `active`. Any other status (canceled, past_due, unpaid, incomplete)
   * resolves to free: the subscription record survives cancellation, so returning
   * subscription.plan unconditionally reported a cancelled user as still being on
   * their old paid tier. That is what made the usage screen show unlimited quotas
   * to users whom checkMonthlyPostLimit was correctly capping at the free
   * allowance.
   *
   * Legacy plan names are normalised here rather than left to a fallback, so this
   * agrees with quota-helpers for every stored value.
   */
  static async getEffectivePlan(userId: string): Promise<UserSubscription['plan']> {
    try {
      const subscription = await this.getUserSubscription(userId);

      if (!subscription) {
        return 'free'; // Default to free plan
      }

      return resolveEntitledPlan(subscription.plan, subscription.subscriptionStatus);
    } catch (error) {
      // Reported: the fallback DENIES, so a paying customer silently drops to
      // the free plan — the mirror image of `getCurrentPlan` above.
      await reportServerError(error, 'subscription.get_effective_plan', { distinctId: userId })
      return 'free'; // Default to free plan
    }
  }

  /**
   * Check if subscription data is stale (not synced in last 24 hours)
   * Returns true if data is stale, false if fresh or no subscription exists
   */
  static async isSubscriptionDataStale(userId: string): Promise<boolean> {
    try {
      const userRef = adminDb.collection(this.COLLECTION_NAME).doc(userId);
      const userDoc = await userRef.get();

      if (!userDoc.exists) {
        return false; // No subscription, not stale
      }

      const data = userDoc.data();
      const lastSyncedAt = data?.lastSyncedAt;

      if (!lastSyncedAt) {
        // No sync timestamp means data might be stale (pre-migration data)
        return true;
      }

      let lastSynced: Date;
      if (lastSyncedAt instanceof admin.firestore.Timestamp) {
        lastSynced = lastSyncedAt.toDate();
      } else if (typeof lastSyncedAt === 'object' && lastSyncedAt !== null && 'toDate' in lastSyncedAt) {
        lastSynced = (lastSyncedAt as { toDate: () => Date }).toDate();
      } else {
        return true; // Invalid timestamp format, consider stale
      }

      const now = new Date();
      const hoursSinceSync = (now.getTime() - lastSynced.getTime()) / (1000 * 60 * 60);
      
      // Consider stale if not synced in last 24 hours
      return hoursSinceSync > 24;
    } catch (error) {
      // Reported: returning stale forces a Stripe re-sync on every call, so a
      // persistent failure here is also a quiet bill.
      await reportServerError(error, 'subscription.is_stale', { distinctId: userId })
      return true; // On error, consider stale to be safe
    }
  }

  /**
   * Get last synced timestamp for subscription
   * Returns null if not available
   */
  static async getLastSyncedAt(userId: string): Promise<Date | null> {
    try {
      const userRef = adminDb.collection(this.COLLECTION_NAME).doc(userId);
      const userDoc = await userRef.get();

      if (!userDoc.exists) {
        return null;
      }

      const data = userDoc.data();
      const lastSyncedAt = data?.lastSyncedAt;

      if (!lastSyncedAt) {
        return null;
      }

      if (lastSyncedAt instanceof admin.firestore.Timestamp) {
        return lastSyncedAt.toDate();
      } else if (typeof lastSyncedAt === 'object' && lastSyncedAt !== null && 'toDate' in lastSyncedAt) {
        return (lastSyncedAt as { toDate: () => Date }).toDate();
      }

      return null;
    } catch (error) {
      // error-reporting: log-only — informational; callers treat null as
      // "never synced" and re-sync, which is the safe direction.
      console.error('❌ Error getting last synced timestamp:', error);
      return null;
    }
  }

  /**
   * Clear all subscription data for a user (used when customer is deleted from Stripe)
   * Uses Admin SDK for server-side operations (bypasses security rules)
   */
  static async clearSubscriptionData(userId: string): Promise<void> {
    try {
      const userRef = adminDb.collection(this.COLLECTION_NAME).doc(userId);
      
      // Check if document exists first
      const userDoc = await userRef.get();
      
      if (!userDoc.exists) {
        // Document doesn't exist, nothing to clear
        return;
      }
      
      // Document exists, update it
      await userRef.update({
        stripeCustomerId: admin.firestore.FieldValue.delete(),
        subscriptionId: admin.firestore.FieldValue.delete(),
        subscriptionStatus: 'canceled',
        plan: 'pro', // Reset to paid tier
        updatedAt: admin.firestore.Timestamp.now(),
      });

    } catch (error) {
      console.error('❌ Error clearing subscription data:', error);
      throw error;
    }
  }

  /**
   * Convert Stripe subscription to Firestore format
   * Throws an error if the price ID is not recognized - new subscriptions MUST have a valid plan
   */
  // Async so the unknown-price report below can be awaited. An un-awaited
  // `reportServerError` on Cloud Run is routinely lost, since the instance can
  // lose CPU the moment the response is written.
  static async convertStripeSubscription(
    userId: string,
    stripeCustomer: Stripe.Customer | Stripe.Response<Stripe.Customer | Stripe.DeletedCustomer>,
    stripeSubscription: Stripe.Subscription
  ): Promise<UserSubscription> {
    // Get the price ID from the subscription items
    const priceId = stripeSubscription.items?.data?.[0]?.price?.id;

    if (!priceId) {
      console.error('❌ No price ID found in subscription:', stripeSubscription.id);
      console.error('❌ Subscription items:', stripeSubscription.items);
      throw new Error('No price ID found in subscription');
    }

    // Map price ID to plan - falls back to product ID if price ID is not recognized
    let plan = this.mapStripePriceToPlan(priceId);

    if (!plan) {
      // Fallback: try to resolve plan by product ID (handles old/migrated price IDs)
      const productId = typeof stripeSubscription.items?.data?.[0]?.price?.product === 'string'
        ? stripeSubscription.items.data[0].price.product
        : (stripeSubscription.items?.data?.[0]?.price?.product as Stripe.Product)?.id;

      if (productId) {
        plan = getPlanFromProductId(productId);
        if (plan) {
          console.warn(`⚠️ [SubscriptionService] Resolved plan '${plan}' via product ID ${productId} (price ID ${priceId} not in config)`);
        }
      }

      if (!plan) {
        // Grant the active tier rather than throwing. This used to throw, and
        // the blast radius was much wider than it looked: `convertStripeSubscription`
        // is called immediately before `saveSubscription` in
        // `handleCheckoutCompleted` and `handleSubscriptionCreated`, so a price
        // missing from config meant the subscription was never written, the
        // webhook still answered 200, Stripe never retried, and a customer who
        // had just paid got nothing. On the sync path it was just as bad in a
        // different way: `lastSyncedAt` is only written on success, so the
        // record stayed permanently stale and every poll retried forever.
        //
        // Reaching here means Stripe says this person is paying for something we
        // cannot name. Denying entitlement is the worse of the two errors, and
        // `handleSubscriptionUpdated` already takes the same view — it keeps the
        // existing plan rather than downgrading on an unknown price.
        //
        // Reported, because a price we cannot map IS a line of our code someone
        // would change: it belongs in `config/stripe/price-ids.*.json`.
        plan = ACTIVE_PLAN;
        await reportServerError(
          new Error(`Unknown price ID: ${priceId}. Add it to config/stripe/price-ids.*.json.`),
          'subscription.unknown_price_id',
          {
            distinctId: userId,
            priceId,
            subscriptionId: stripeSubscription.id,
            grantedPlan: plan,
          }
        );
      }
    }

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
      plan,
      currentPeriodStart: typeof subscription.current_period_start === 'number' ? new Date(subscription.current_period_start * 1000) : undefined,
      currentPeriodEnd: typeof subscription.current_period_end === 'number' ? new Date(subscription.current_period_end * 1000) : undefined,
      trialEnd: typeof subscription.trial_end === 'number' ? new Date(subscription.trial_end * 1000) : undefined,
      cancelAtPeriodEnd: Boolean(subscription.cancel_at_period_end),
    };
  }

  /**
   * Map Stripe price ID to subscription plan
   * Returns null if the price ID is not recognized - callers must handle this case
   */
  static mapStripePriceToPlan(priceId: string): UserSubscription['plan'] | null {

    // Use centralized price ID lookup
    const plan = getPlanFromPriceId(priceId);

    if (plan) {
      return plan;
    }

    // Log warning when price ID doesn't match - this could indicate:
    // 1. Price ID from wrong environment (dev vs stg vs prd)
    // 2. New price ID not added to config
    // 3. Subscription created with an old/legacy price ID
    console.warn(`⚠️ [SubscriptionService] Unknown price ID: ${priceId}`);
    console.warn(`⚠️ [SubscriptionService] Check if this price ID exists in config/stripe/price-ids.*.json`);

    return null; // Return null instead of defaulting - let caller decide what to do
  }

  /**
   * Check if user has any active subscriptions
   */
  static async hasActiveSubscription(userId: string): Promise<boolean> {
    try {
      const subscription = await this.getUserSubscription(userId);
      return subscription ? ['active', 'trialing'].includes(subscription.subscriptionStatus) : false;
    } catch (error) {
      // Reported. A Firestore or Stripe failure here does not surface to the
      // user as an error — it silently returns a different entitlement answer,
      // so someone quietly gains or loses access and nothing anywhere says so.
      // That is precisely "a line of our code someone would change".
      await reportServerError(error, 'subscription.has_active_subscription', { distinctId: userId })
      return false;
    }
  }

  /**
   * Check if user is currently in trial period
   * Uses Admin SDK for server-side operations
   * Supports both trialEnd (from subscription) and trialEndDate (legacy from payment setup)
   */
  static async isInTrial(userId: string): Promise<boolean> {
    try {
      const userRef = adminDb.collection(this.COLLECTION_NAME).doc(userId);
      const userDoc = await userRef.get();

      if (userDoc.exists) {
        const data = userDoc.data();
        // Check trialEnd first (preferred), fallback to trialEndDate for backward compatibility
        const trialEndTimestamp = data?.trialEnd || data?.trialEndDate;
        
        if (!trialEndTimestamp) return false;

        let trialEnd: Date;
        if (trialEndTimestamp instanceof admin.firestore.Timestamp) {
          trialEnd = trialEndTimestamp.toDate();
        } else if (typeof trialEndTimestamp === 'object' && trialEndTimestamp !== null && 'toDate' in trialEndTimestamp) {
          trialEnd = (trialEndTimestamp as { toDate: () => Date }).toDate();
        } else {
          trialEnd = new Date(trialEndTimestamp as string | number);
        }
        
        return new Date() < trialEnd;
      }
      
      return false;
    } catch (error) {
      // Reported. A Firestore or Stripe failure here does not surface to the
      // user as an error — it silently returns a different entitlement answer,
      // so someone quietly gains or loses access and nothing anywhere says so.
      // That is precisely "a line of our code someone would change".
      await reportServerError(error, 'subscription.is_in_trial', { distinctId: userId })
      return false;
    }
  }

  /**
   * Check if user has access to platform (either in trial or has active subscription)
   */
  static async hasPlatformAccess(userId: string): Promise<boolean> {
    // No try/catch, deliberately. Both callees swallow their own failures and
    // return `false` — and each reports before doing so — so neither promise can
    // reject and `Promise.all` cannot either. The catch that used to be here was
    // unreachable: dead code that read as coverage and would have made an
    // audit's "this path is instrumented" true in letter and false in fact.
    const [hasActiveSubscription, isInTrial] = await Promise.all([
      this.hasActiveSubscription(userId),
      this.isInTrial(userId),
    ]);

    return hasActiveSubscription || isInTrial;
  }

  /**
   * Get days remaining in trial
   * Uses Admin SDK for server-side operations
   * Supports both trialEnd (from subscription) and trialEndDate (legacy from payment setup)
   */
  static async getTrialDaysRemaining(userId: string): Promise<number> {
    try {
      const userRef = adminDb.collection(this.COLLECTION_NAME).doc(userId);
      const userDoc = await userRef.get();

      if (userDoc.exists) {
        const data = userDoc.data();
        // Check trialEnd first (preferred), fallback to trialEndDate for backward compatibility
        const trialEndTimestamp = data?.trialEnd || data?.trialEndDate;
        
        if (!trialEndTimestamp) return 0;

        let trialEnd: Date;
        if (trialEndTimestamp instanceof admin.firestore.Timestamp) {
          trialEnd = trialEndTimestamp.toDate();
        } else if (typeof trialEndTimestamp === 'object' && trialEndTimestamp !== null && 'toDate' in trialEndTimestamp) {
          trialEnd = (trialEndTimestamp as { toDate: () => Date }).toDate();
        } else {
          trialEnd = new Date(trialEndTimestamp as string | number);
        }
        
        const now = new Date();
        const daysRemaining = Math.ceil((trialEnd.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
        
        return Math.max(0, daysRemaining);
      }
      
      return 0;
    } catch (error) {
      // Reported: zero days renders as "trial expired", which pushes a user who
      // is still inside their trial toward paying.
      await reportServerError(error, 'subscription.trial_days_remaining', { distinctId: userId })
      return 0;
    }
  }

  /**
   * Get subscription plan name from price ID
   */
  static getPlanNameFromPriceId(priceId: string): string {
    const plan = getPlanFromPriceId(priceId);
    
    if (!plan) {
      return 'Unknown';
    }
    
    // Capitalize first letter
    return plan.charAt(0).toUpperCase() + plan.slice(1);
  }

  /**
   * Check if subscription has usage-based AI credits subscription item
   * Uses Stripe API to check subscription items
   */
  static async hasMeteredPriceItem(subscriptionId: string, meteredPriceId: string): Promise<boolean> {
    try {
      if (!process.env.STRIPE_SECRET_KEY) {
        return false;
      }

      const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
        apiVersion: '2025-08-27.basil',
      });

      const subscription = await stripe.subscriptions.retrieve(subscriptionId, {
        expand: ['items.data.price'],
      });

      return subscription.items.data.some(
        (item) => item.price.id === meteredPriceId
      );
    } catch (error) {
      // error-reporting: log-only — read against Stripe for a billing display;
      // false hides an add-on line rather than changing what the user can do.
      console.error('❌ Error checking metered price item:', error);
      return false;
    }
  }

  /**
   * Add metered price subscription item to subscription (if not already present)
   * Uses Stripe API to add subscription item
   */
  static async addMeteredPriceItem(
    subscriptionId: string,
    meteredPriceId: string
  ): Promise<Stripe.SubscriptionItem | null> {
    try {
      if (!process.env.STRIPE_SECRET_KEY) {
        throw new Error('STRIPE_SECRET_KEY not configured');
      }

      const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
        apiVersion: '2025-08-27.basil',
      });

      // Check if item already exists
      const hasItem = await this.hasMeteredPriceItem(subscriptionId, meteredPriceId);
      if (hasItem) {
        // Get existing item
        const subscription = await stripe.subscriptions.retrieve(subscriptionId);
        const existingItem = subscription.items.data.find(
          (item) => item.price.id === meteredPriceId
        );
        return existingItem || null;
      }

      // Add metered price item to subscription
      const subscriptionItem = await stripe.subscriptionItems.create({
        subscription: subscriptionId,
        price: meteredPriceId,
      });

      console.log(`✅ Added metered price item to subscription ${subscriptionId}`);
      return subscriptionItem;
    } catch (error) {
      console.error('❌ Error adding metered price item:', error);
      throw error;
    }
  }

  /**
   * Get current usage period for a subscription
   * Returns the start and end dates of the current billing period
   */
  static async getCurrentUsagePeriod(
    subscriptionId: string
  ): Promise<{ start: Date; end: Date } | null> {
    try {
      if (!process.env.STRIPE_SECRET_KEY) {
        return null;
      }

      const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
        apiVersion: '2025-08-27.basil',
      });

      const subscription = await stripe.subscriptions.retrieve(subscriptionId);

      // Cast subscription to access period properties (Stripe uses snake_case in API responses)
      const subscriptionData = subscription as unknown as {
        current_period_start?: number;
        current_period_end?: number;
      };

      if (!subscriptionData.current_period_start || !subscriptionData.current_period_end) {
        return null;
      }

      return {
        start: new Date(subscriptionData.current_period_start * 1000),
        end: new Date(subscriptionData.current_period_end * 1000),
      };
    } catch (error) {
      // error-reporting: log-only — callers render "unknown period" rather than
      // acting on it.
      console.error('❌ Error getting usage period:', error);
      return null;
    }
  }

  /**
   * Record usage to Stripe Usage Records API
   * This is called when users exceed their monthly allocation
   */
  static async recordUsageToStripe(
    subscriptionItemId: string,
    quantity: number,
    timestamp?: number
  ): Promise<void> {
    try {
      if (!process.env.STRIPE_SECRET_KEY) {
        throw new Error('STRIPE_SECRET_KEY not configured');
      }

      const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
        apiVersion: '2025-08-27.basil',
      });

      // Type assertion needed as Stripe TypeScript types don't include usageRecords
      const stripeWithUsageRecords = stripe as Stripe & {
        usageRecords: {
          create: (
            subscriptionItemId: string,
            params: { quantity: number; timestamp: number }
          ) => Promise<unknown>;
        };
      };
      await stripeWithUsageRecords.usageRecords.create(subscriptionItemId, {
        quantity,
        timestamp: timestamp || Math.floor(Date.now() / 1000),
      });

      console.log(`✅ Recorded ${quantity} units to Stripe usage records`);
    } catch (error) {
      console.error('❌ Error recording usage to Stripe:', error);
      throw error;
    }
  }
} 