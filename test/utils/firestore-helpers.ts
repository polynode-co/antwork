import { getAdminDb, admin } from '@/lib/firebase-admin';
import { UserSubscription } from '@/services/subscription-service';

const adminDb = getAdminDb();

/**
 * Test utilities for Firestore operations
 */

/**
 * Create a test user document in Firestore
 */
export async function createTestUser(
  userId: string,
  data?: Partial<{
    email: string;
    stripeCustomerId: string;
    subscriptionId: string;
    subscriptionStatus: UserSubscription['subscriptionStatus'];
    plan: UserSubscription['plan'];
    aiCreditsUsed: number;
  }>
): Promise<void> {
  const userRef = adminDb.collection('users').doc(userId);
  await userRef.set(
    {
      uid: userId,
      email: data?.email || `test_${userId}@example.com`,
      stripeCustomerId: data?.stripeCustomerId || '',
      subscriptionId: data?.subscriptionId || '',
      subscriptionStatus: data?.subscriptionStatus || 'active',
      plan: data?.plan || 'starter',
      aiCreditsUsed: data?.aiCreditsUsed || 0,
      createdAt: admin.firestore.Timestamp.now(),
      updatedAt: admin.firestore.Timestamp.now(),
    },
    { merge: true }
  );
}

/**
 * Get test user document from Firestore
 */
export async function getTestUser(userId: string): Promise<Record<string, unknown> | null> {
  const userRef = adminDb.collection('users').doc(userId);
  const userDoc = await userRef.get();
  
  if (!userDoc.exists) {
    return null;
  }
  
  return userDoc.data() || null;
}

/**
 * Clean up test user document from Firestore
 */
export async function deleteTestUser(userId: string): Promise<void> {
  const userRef = adminDb.collection('users').doc(userId);
  await userRef.delete();
}

/**
 * Update test user subscription data
 */
export async function updateTestUserSubscription(
  userId: string,
  subscriptionData: Partial<UserSubscription>
): Promise<void> {
  const userRef = adminDb.collection('users').doc(userId);
  const updateData: Record<string, unknown> = {
    updatedAt: admin.firestore.Timestamp.now(),
  };

  if (subscriptionData.stripeCustomerId) {
    updateData.stripeCustomerId = subscriptionData.stripeCustomerId;
  }
  if (subscriptionData.subscriptionId) {
    updateData.subscriptionId = subscriptionData.subscriptionId;
  }
  if (subscriptionData.subscriptionStatus) {
    updateData.subscriptionStatus = subscriptionData.subscriptionStatus;
  }
  if (subscriptionData.plan) {
    updateData.plan = subscriptionData.plan;
  }
  if (subscriptionData.currentPeriodStart) {
    updateData.currentPeriodStart = admin.firestore.Timestamp.fromDate(
      subscriptionData.currentPeriodStart
    );
  }
  if (subscriptionData.currentPeriodEnd) {
    updateData.currentPeriodEnd = admin.firestore.Timestamp.fromDate(
      subscriptionData.currentPeriodEnd
    );
  }
  if (subscriptionData.trialEnd) {
    updateData.trialEnd = admin.firestore.Timestamp.fromDate(subscriptionData.trialEnd);
  }
  if (subscriptionData.cancelAtPeriodEnd !== undefined) {
    updateData.cancelAtPeriodEnd = subscriptionData.cancelAtPeriodEnd;
  }

  await userRef.set(updateData, { merge: true });
}

/**
 * Query subscription state for a user
 */
export async function getSubscriptionState(
  userId: string
): Promise<UserSubscription | null> {
  const userRef = adminDb.collection('users').doc(userId);
  const userDoc = await userRef.get();

  if (!userDoc.exists) {
    return null;
  }

  const data = userDoc.data() as Record<string, unknown>;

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

  return {
    userId,
    stripeCustomerId: (data.stripeCustomerId as string) || '',
    subscriptionId: (data.subscriptionId as string) || '',
    subscriptionStatus: (data.subscriptionStatus as UserSubscription['subscriptionStatus']) || 'active',
    plan: (data.plan as UserSubscription['plan']) || 'starter',
    currentPeriodStart: toDate(data.currentPeriodStart),
    currentPeriodEnd: toDate(data.currentPeriodEnd),
    trialEnd: toDate(data.trialEnd),
    cancelAtPeriodEnd: (data.cancelAtPeriodEnd as boolean) || false,
  };
}

/**
 * Clean up all test data (use with caution)
 */
export async function cleanupTestData(userIds: string[]): Promise<void> {
  const batch = adminDb.batch();
  
  for (const userId of userIds) {
    const userRef = adminDb.collection('users').doc(userId);
    batch.delete(userRef);
  }
  
  await batch.commit();
}
