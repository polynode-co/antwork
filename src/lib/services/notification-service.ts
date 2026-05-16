import { getAdminDb, admin } from '@/lib/firebase-admin';
import type { SocialAccount } from '@/types/database';

const adminDb = getAdminDb();

/**
 * Notification types
 */
export type NotificationType = 
  | 'token_expiring_soon'
  | 'token_expired'
  | 'token_refresh_failed'
  | 'connection_lost';

/**
 * Create a notification for a user
 */
export async function createNotification(
  userId: string,
  workspaceId: string,
  type: NotificationType,
  title: string,
  message: string,
  actionUrl?: string,
  metadata?: Record<string, unknown>
): Promise<void> {
  try {
    await adminDb.collection('notifications').add({
      userId,
      workspaceId,
      type,
      title,
      message,
      actionUrl,
      metadata,
      read: false,
      createdAt: admin.firestore.Timestamp.now(),
    });
    
    console.log(`Created notification for user ${userId}: ${title}`);
  } catch (error) {
    console.error('Error creating notification:', error);
    // Don't throw - notifications are non-critical
  }
}

/**
 * Notify user about expiring token
 */
export async function notifyTokenExpiring(
  account: SocialAccount,
  daysUntilExpiry: number
): Promise<void> {
  const message = daysUntilExpiry <= 0
    ? `Your ${account.platform} account "${account.accountName}" connection has expired. Please reconnect to continue publishing.`
    : `Your ${account.platform} account "${account.accountName}" connection will expire in ${daysUntilExpiry} day${daysUntilExpiry === 1 ? '' : 's'}. Please reconnect to avoid interruptions.`;
  
  await createNotification(
    account.ownerId,
    account.workspaceId,
    daysUntilExpiry <= 0 ? 'token_expired' : 'token_expiring_soon',
    `${account.platform.charAt(0).toUpperCase() + account.platform.slice(1)} Connection ${daysUntilExpiry <= 0 ? 'Expired' : 'Expiring Soon'}`,
    message,
    `/workspace/${account.workspaceId}/dashboard#socials`,
    {
      accountId: account.id,
      platform: account.platform,
      accountName: account.accountName,
      daysUntilExpiry,
    }
  );
}

/**
 * Notify user about failed token refresh
 */
export async function notifyTokenRefreshFailed(
  account: SocialAccount,
  error: string
): Promise<void> {
  await createNotification(
    account.ownerId,
    account.workspaceId,
    'token_refresh_failed',
    `${account.platform.charAt(0).toUpperCase() + account.platform.slice(1)} Connection Needs Attention`,
    `Failed to refresh your ${account.platform} account "${account.accountName}" connection. Please reconnect your account.`,
    `/workspace/${account.workspaceId}/dashboard#socials`,
    {
      accountId: account.id,
      platform: account.platform,
      accountName: account.accountName,
      error,
    }
  );
}

/**
 * Notify user about lost connection
 */
export async function notifyConnectionLost(
  account: SocialAccount,
  reason: string
): Promise<void> {
  await createNotification(
    account.ownerId,
    account.workspaceId,
    'connection_lost',
    `${account.platform.charAt(0).toUpperCase() + account.platform.slice(1)} Connection Lost`,
    `Your ${account.platform} account "${account.accountName}" connection was lost: ${reason}. Please reconnect to continue publishing.`,
    `/workspace/${account.workspaceId}/dashboard#socials`,
    {
      accountId: account.id,
      platform: account.platform,
      accountName: account.accountName,
      reason,
    }
  );
}

/**
 * Check and notify users about expiring tokens
 */
export async function checkAndNotifyExpiringTokens(): Promise<{
  notified: number;
  results: Array<{ accountId: string; platform: string; daysUntilExpiry: number }>;
}> {
  const results: Array<{ accountId: string; platform: string; daysUntilExpiry: number }> = [];
  let notified = 0;
  
  // Get all active social accounts
  const accountsSnapshot = await adminDb
    .collection('social_accounts')
    .where('isActive', '==', true)
    .get();
  
  const accounts: SocialAccount[] = accountsSnapshot.docs.map(doc => {
    const data = doc.data();
    return {
      id: doc.id,
      ...data,
      connectedAt: data.connectedAt?.toDate(),
      lastSyncAt: data.lastSyncAt?.toDate(),
      expiresAt: data.expiresAt?.toDate(),
      lastHealthCheckAt: data.lastHealthCheckAt?.toDate(),
    } as SocialAccount;
  });
  
  for (const account of accounts) {
    // Skip accounts without expiration dates (should not happen in new system)
    if (!account.expiresAt) {
      console.warn(`Account ${account.id} (${account.platform}) missing expiresAt, skipping notification check`);
      continue;
    }
    
    const expiresAt = account.expiresAt instanceof Date 
      ? account.expiresAt 
      : (account.expiresAt as { toDate: () => Date }).toDate();
    
    const daysUntilExpiry = Math.ceil(
      (expiresAt.getTime() - Date.now()) / (24 * 60 * 60 * 1000)
    );
    
    // Notify if expiring within 7 days (for platforms that can't refresh) or 30 days (for platforms that can refresh)
    const notificationThreshold = (account.platform === 'threads' || account.platform === 'facebook') ? 7 : 30;
    
    if (daysUntilExpiry <= notificationThreshold && daysUntilExpiry >= -7) {
      // Check if we've already notified recently (within last 24 hours)
      const lastNotification = account.lastHealthCheckAt;
      const shouldNotify = !lastNotification || 
        (lastNotification instanceof Date && 
         Date.now() - lastNotification.getTime() > 24 * 60 * 60 * 1000);
      
      if (shouldNotify) {
        await notifyTokenExpiring(account, daysUntilExpiry);
        notified++;
        results.push({
          accountId: account.id,
          platform: account.platform,
          daysUntilExpiry,
        });
      }
    }
  }
  
  return {
    notified,
    results,
  };
}























