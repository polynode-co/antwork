import type { SocialAccount } from '@/types/database';

/**
 * Check if Threads access token is expired or about to expire (within 7 days)
 * Returns true if token needs reconnection
 */
export function isThreadsTokenExpired(account: SocialAccount): boolean {
  if (!account.expiresAt) {
    // No expiration date - assume valid but log warning
    console.warn(`Threads account ${account.accountName} has no expiration date set`);
    return false;
  }
  
  // Handle both Date and Firestore Timestamp types
  let expiresAt: Date;
  if (account.expiresAt instanceof Date) {
    expiresAt = account.expiresAt;
  } else if (account.expiresAt && typeof account.expiresAt === 'object' && 'toDate' in account.expiresAt) {
    // Firestore Timestamp
    expiresAt = (account.expiresAt as { toDate: () => Date }).toDate();
  } else {
    // Unknown type, assume valid
    return false;
  }
  
  // Warn if token expires within 7 days or is already expired
  const sevenDaysFromNow = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const isExpired = expiresAt <= sevenDaysFromNow;
  
  if (isExpired) {
    const daysUntilExpiry = Math.ceil((expiresAt.getTime() - Date.now()) / (24 * 60 * 60 * 1000));
    console.warn(`Threads token for ${account.accountName} is expired or expiring soon (${daysUntilExpiry} days)`);
  }
  
  return isExpired;
}

