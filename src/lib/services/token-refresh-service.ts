import { getAdminDb } from '@/lib/firebase-admin';
import { isSeededAccount } from '@/lib/socials/seeded-accounts';
import { Timestamp, FieldValue } from 'firebase-admin/firestore';
import { log } from '@/lib/log';
import { isInstagramCheckpoint } from '@/lib/platforms/common/error-parser';
import type { SocialAccount } from '@/types/database';
import { refreshLinkedInToken } from '@/lib/platforms/linkedin/token';
import { refreshXToken } from '@/lib/platforms/x/token';
import { refreshYouTubeToken } from '@/lib/platforms/youtube/token';
import { refreshInstagramToken } from '@/lib/platforms/instagram/token';
import { refreshTikTokToken } from '@/lib/platforms/tiktok/token';
import { refreshPinterestToken } from '@/lib/platforms/pinterest/token';
import { refreshThreadsToken } from '@/lib/platforms/threads/token';
import { refreshBlueskyToken } from '@/lib/platforms/bluesky/token';
import { isGoogleBusinessTokenExpired, refreshGoogleBusinessToken } from '@/lib/platforms/google-business/token';
import { isTokenExpired } from '@/lib/platforms/common/token-utils';
import { isXTokenExpired } from '@/lib/platforms/x/token';
import { isYouTubeTokenExpired } from '@/lib/platforms/youtube/token';
import { isInstagramTokenExpired } from '@/lib/platforms/instagram/token';
import { isThreadsTokenExpired } from '@/lib/platforms/threads/token';
import { emitAccountEvent } from '@/lib/webhooks/emit';
import { recordTokenExpired } from '@/lib/socials/token-expired-event';

const adminDb = getAdminDb();

/**
 * Platform-specific refresh functions
 */
const REFRESH_FUNCTIONS: Record<string, (account: SocialAccount) => Promise<string>> = {
  linkedin: refreshLinkedInToken,
  x: refreshXToken,
  youtube: refreshYouTubeToken,
  instagram: refreshInstagramToken,
  tiktok: refreshTikTokToken,
  pinterest: refreshPinterestToken,
  threads: refreshThreadsToken,
  bluesky: refreshBlueskyToken,
  google_business: refreshGoogleBusinessToken,
  // Note: Facebook uses long-lived tokens that are refreshed automatically by Meta
};

/**
 * Platforms whose refresh genuinely needs a stored `refreshToken`.
 *
 * Everything here uses a standard OAuth refresh grant. Instagram and Threads
 * are deliberately absent: their refresh takes the current access token, so
 * requiring a `refreshToken` on them is requiring a field the platform never
 * issues.
 */
export const PLATFORMS_NEEDING_REFRESH_TOKEN = new Set(['linkedin', 'x', 'youtube', 'tiktok', 'pinterest', 'bluesky', 'google_business']);

/**
 * Platform-specific expiration check functions
 */
const EXPIRATION_CHECK_FUNCTIONS: Record<string, (account: SocialAccount) => boolean> = {
  linkedin: (account) => isTokenExpired(account, 7 * 24 * 60),
  x: isXTokenExpired,
  youtube: isYouTubeTokenExpired,
  google_business: isGoogleBusinessTokenExpired,
  instagram: isInstagramTokenExpired,
  threads: isThreadsTokenExpired,
  tiktok: (account) => isTokenExpired(account, 30 * 24 * 60), // 30 days buffer (refresh token expires in 1 year)
  pinterest: (account) => isTokenExpired(account, 7 * 24 * 60),
  // `expiresAt` is the REFRESH JWT's expiry (see bluesky/token.ts). Rotating
  // it a week out keeps an account nobody publishes from alive; the access
  // JWT is refreshed on demand wherever it is used.
  bluesky: (account) => isTokenExpired(account, 7 * 24 * 60),
  // Facebook: long-lived tokens, no expiration check needed
};

/**
 * Retry configuration for token refresh
 */
interface RetryConfig {
  maxRetries: number;
  initialDelayMs: number;
  maxDelayMs: number;
  backoffMultiplier: number;
}

const DEFAULT_RETRY_CONFIG: RetryConfig = {
  maxRetries: 3,
  initialDelayMs: 1000,
  maxDelayMs: 10000,
  backoffMultiplier: 2,
};

/**
 * Sleep utility for retry delays
 */
function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Refresh token with exponential backoff retry logic
 */
export async function refreshTokenWithRetry(
  account: SocialAccount,
  refreshFn: (account: SocialAccount) => Promise<string>,
  config: RetryConfig = DEFAULT_RETRY_CONFIG
): Promise<string> {
  let lastError: Error | null = null;
  
  for (let attempt = 0; attempt <= config.maxRetries; attempt++) {
    try {
      const newToken = await refreshFn(account);
      console.log(`✓ Successfully refreshed ${account.platform} token for account ${account.accountName} (attempt ${attempt + 1})`);
      return newToken;
    } catch (error) {
      // error-reporting: log-only — on the branch that does NOT rethrow. This
      // is a retry loop: a retryable failure loops, and a non-retryable one
      // breaks out to the unconditional throw after the loop. Nothing is
      // swallowed, it just leaves by a different door.
      lastError = error instanceof Error ? error : new Error(String(error));
      console.error(`Token refresh attempt ${attempt + 1}/${config.maxRetries + 1} failed for ${account.platform} account ${account.accountName}:`, lastError.message);
      
      // Don't retry on certain errors (e.g., invalid refresh token)
      // Check for non-retryable errors that indicate the refresh token is invalid/revoked
      const isNonRetryableError = 
        lastError.message.includes('needs to be reconnected') || 
        lastError.message.includes('Please reconnect') ||
        lastError.message.includes('invalid_grant') ||
        lastError.message.includes('unauthorized_client') ||
        lastError.message.includes('invalid_client') ||
        // Instagram's checkpoint lasts until the owner acts; retrying in a
        // second only asks again.
        isInstagramCheckpoint(lastError.message) ||
        // YouTube-specific: check for OAuth error codes in the message
        (account.platform === 'youtube' && (
          lastError.message.includes('unauthorized_client') ||
          lastError.message.includes('invalid_client')
        ));
      
      if (isNonRetryableError) {
        console.error(`Non-retryable error for ${account.platform} account ${account.accountName}:`, lastError.message);
        throw lastError;
      }
      
      // If this was the last attempt, throw the error
      if (attempt === config.maxRetries) {
        break;
      }
      
      // Calculate delay with exponential backoff
      const delay = Math.min(
        config.initialDelayMs * Math.pow(config.backoffMultiplier, attempt),
        config.maxDelayMs
      );
      
      console.log(`Retrying token refresh for ${account.platform} account ${account.accountName} in ${delay}ms...`);
      await sleep(delay);
    }
  }
  
  // All retries failed
  throw lastError || new Error(`Failed to refresh token after ${config.maxRetries + 1} attempts`);
}

/**
 * Check if account token needs refresh
 * 
 * For platforms that use lastSyncAt (X, YouTube), checks lastSyncAt.
 * For other platforms, requires expiresAt to be set.
 */
export function needsTokenRefresh(account: SocialAccount): boolean {
  const checkFn = EXPIRATION_CHECK_FUNCTIONS[account.platform];
  if (!checkFn) {
    // Platform doesn't support refresh or doesn't have expiration check
    return false;
  }
  
  // Platforms that use lastSyncAt don't require expiresAt
  const usesLastSyncAt = ['x', 'youtube', 'google_business'].includes(account.platform);
  
  if (!usesLastSyncAt && !account.expiresAt) {
    throw new Error(`Token expiration date (expiresAt) is required for ${account.platform} account ${account.accountName}`);
  }
  
  return checkFn(account);
}


/**
 * Record that only the user can fix this account.
 *
 * The two guards below return BEFORE the try/catch that writes
 * `tokenHealthStatus`, so the one pair of paths that knows for certain a
 * refresh is impossible were the only ones that never said so. Accounts sat at `expired` —
 * which reads as "might come back" — while the
 * nightly job retried them forever at a guaranteed instant failure.
 *
 * `needs_reconnection` blocks future refresh attempts, and that is the point
 * here. It was WRONG for Instagram (#1063), where a transient probe failure
 * condemned a token that was still refreshable; it is right for this, because
 * "has no refresh token" is structural, not transient. The OAuth callback sets
 * `tokenHealthStatus: 'healthy'` again, so it self-heals the moment the user
 * reconnects.
 */
async function markUnrefreshable(account: SocialAccount, reason: string): Promise<void> {
  if (account.tokenHealthStatus === 'needs_reconnection') return;
  try {
    await adminDb.collection('social_accounts').doc(account.id).update({
      tokenHealthStatus: 'needs_reconnection',
      lastHealthCheckAt: Timestamp.now(),
    });
    await emitAccountEvent('account.needs_reconnect', account.id, account.workspaceId);
    await recordTokenExpired(account, reason);
  } catch (error) {
    // error-reporting: log-only — failing to record the state must not turn one
    // unrefreshable account into a failed run for everyone after it.
    console.error(`Could not mark ${account.platform} account ${account.id} unrefreshable:`, error);
  }
}

/**
 * Why a refresh ended the way it did.
 *
 * Deliberately coarse and closed, for the same reason the publish-failure metric's
 * `reason` is: this becomes a Cloud Monitoring label, and a label with a
 * hundred values is a message field that cannot be grouped. Eight platforms x
 * five outcomes is the whole cardinality.
 */
export type RefreshOutcome =
  /** The platform issued a new token. */
  | 'refreshed'
  /** No refresh function for this platform — Facebook, by design. */
  | 'unsupported'
  /** Needs a stored refresh token and has none. */
  | 'no_refresh_token'
  /** The platform refused: expired, revoked, invalid_grant. Only the user can fix it. */
  | 'rejected'
  /** Anything else — a 5xx, a timeout, a shape we did not expect. */
  | 'error';

/**
 * Refresh token for a single account.
 *
 * Two stages so that EVERY outcome is counted. `attemptRefresh` returns from
 * six places; the wrapper is the one funnel where the result is recorded.
 *
 * Before this, successes were logged nowhere at all — the failure path had a
 * `console.error` per account and the success path had nothing. So "is token
 * renewal working?" could only be answered by reading `lastSyncAt` out of
 * Firestore and inferring, which is both laborious and wrong: LinkedIn's
 * refresh does not write `lastSyncAt`, so its accounts were unmeasurable,
 * and reading `expiresAt` instead cannot tell a refresh from a reconnection.
 * The first attempt at answering it this way got the number wrong.
 *
 * a log-based metric in the infrastructure repo counts the line below,
 * labelled by platform and outcome. This is a machine question, so it belongs
 * in Cloud Monitoring rather than PostHog — the user-facing half is already
 * `social_account_token_expired`.
 */
export async function refreshAccountToken(
  account: SocialAccount,
): Promise<{ success: boolean; error?: string }> {
  const startedAt = Date.now();
  const result = await attemptRefresh(account);

  log[result.success ? 'info' : 'warn'](
    result.success
      ? `Refreshed ${account.platform} token for ${account.accountName}`
      : `Could not refresh ${account.platform} token for ${account.accountName}: ${result.outcome}`,
    {
      job: 'token_refresh',
      event: 'token_refresh_completed',
      platform: account.platform,
      outcome: result.outcome,
      // Ids live in the payload, never in a label: cardinality is free here and
      // fatal there.
      account_id: account.id,
      owner_id: account.ownerId,
      duration_ms: Date.now() - startedAt,
      ...(result.error ? { error: result.error } : {}),
    },
  );

  return { success: result.success, ...(result.error ? { error: result.error } : {}) };
}

async function attemptRefresh(
  account: SocialAccount,
): Promise<{ success: boolean; error?: string; outcome: RefreshOutcome }> {
  const refreshFn = REFRESH_FUNCTIONS[account.platform];
  
  if (!refreshFn) {
    const error = `Token refresh not supported for ${account.platform} accounts`;
    await markUnrefreshable(account, error);
    return { success: false, error, outcome: 'unsupported' };
  }
  
  // NOT `if (!account.refreshToken)`.
  //
  // Instagram and Threads use flows where the ACCESS token is its own refresh
  // credential — `ig_refresh_token` and `th_refresh_token` take the current
  // token and return a new one. Their callbacks correctly store no
  // `refreshToken` at all, so this guard returned before `refreshInstagramToken`
  // could ever run. Registered in the map, correctly selected by the expiry
  // check, and unreachable.
  //
  // Every night, for as long as the job has existed. Instagram tokens live 60
  // days and die permanently if not refreshed inside that window, so an
  // Instagram account could expire, unrecoverable without the user
  // reconnecting. Threads has the identical bug
  // and survived only because the 6-hourly metrics job calls its refresh
  // directly; that job skips posts older than 30 days, which is why Instagram
  // did not get the same reprieve.
  //
  // `REFRESH_FUNCTIONS` already answers "can this platform refresh". Asking a
  // second, wrong question is what broke it.
  if (PLATFORMS_NEEDING_REFRESH_TOKEN.has(account.platform) && !account.refreshToken) {
    const error = `No refresh token available for ${account.platform} account`;
    await markUnrefreshable(account, error);
    return { success: false, error, outcome: 'no_refresh_token' };
  }
  
  try {
    await refreshTokenWithRetry(account, refreshFn);
    
    // Update token health status
    const accountRef = adminDb.collection('social_accounts').doc(account.id);
    await accountRef.update({
      tokenHealthStatus: 'healthy',
      lastHealthCheckAt: Timestamp.now(),
      // Instagram refuses a refresh at a checkpoint, so one that went through
      // means the owner cleared it (`platform-hold.ts`).
      ...(account.instagramCheckpointAt ? { instagramCheckpointAt: FieldValue.delete() } : {}),
    });
    
    return { success: true, outcome: 'refreshed' };
  } catch (error) {
    // error-reporting: log-only — an invalid or unrefreshable token is a product
    // outcome — the account is flagged for reconnection, not a defect here
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error(`Failed to refresh token for ${account.platform} account ${account.accountName}:`, errorMessage);
    
    // Update token health status based on error
    const accountRef = adminDb.collection('social_accounts').doc(account.id);
    const updateData: Record<string, FieldValue | string | boolean> = {
      lastHealthCheckAt: Timestamp.now(),
    };
    
    const needsReconnection = errorMessage.includes('needs to be reconnected') || 
        errorMessage.includes('Please reconnect') ||
        errorMessage.includes('invalid_grant');
    
    if (isInstagramCheckpoint(errorMessage)) {
      // Instagram holding the account until its owner clears a notice on
      // instagram.com. The token is not dead: once they do, it validates and
      // publishes again, even after nights marked `expired`. So it stays publishable, and the
      // publish itself says what to do (`isInstagramCheckpoint` advice), rather
      // than every post being refused and the owner told to reconnect.
      updateData.tokenHealthStatus = 'healthy';
      updateData.instagramCheckpointAt = Timestamp.now();
    } else if (needsReconnection) {
      // Deliberately does NOT set isActive = false. Deactivating hides the account
      // from the Socials page (which filters on isActive), and that page holds the
      // only Reconnect button — so the user could never recover it. tokenHealthStatus
      // alone marks it dead; the publishable set filters on that instead.
      updateData.tokenHealthStatus = 'needs_reconnection';
    } else {
      updateData.tokenHealthStatus = 'expired';
    }
    
    await accountRef.update(updateData);
    // Once per transition: the cron retries a dead account every night.
    if (updateData.tokenHealthStatus === 'healthy') {
      // A checkpoint leaves the status `healthy`, so its mark is the state: the
      // night that sets it is counted, the retries while it stands are not.
      if (!account.instagramCheckpointAt) await recordTokenExpired(account, errorMessage);
    } else if (updateData.tokenHealthStatus !== account.tokenHealthStatus) {
      await emitAccountEvent('account.needs_reconnect', account.id, account.workspaceId);
      await recordTokenExpired(account, errorMessage);
    }
    
    return {
      success: false,
      error: errorMessage,
      // `needsReconnection` is the same string test that decides the health
      // status above, so the counter and the account agree by construction.
      outcome: needsReconnection ? 'rejected' : 'error',
    };
  }
}

/**
 * Refresh tokens for all accounts that need refresh
 * Returns summary of refresh operations
 */
export async function refreshExpiringTokens(daysAhead: number = 7): Promise<{
  total: number;
  refreshed: number;
  failed: number;
  skipped: number;
  /** `ownerId` rides along so the caller can attribute a failure to a person. */
  results: Array<{ accountId: string; ownerId: string; platform: string; accountName: string; success: boolean; error?: string }>;
}> {
  const results: Array<{ accountId: string; ownerId: string; platform: string; accountName: string; success: boolean; error?: string }> = [];
  
  // Get all active social accounts
  const accountsSnapshot = await adminDb
    .collection('social_accounts')
    .where('isActive', '==', true)
    .get();
  
  const accounts: SocialAccount[] = accountsSnapshot.docs.filter(doc => !isSeededAccount(doc.data())).map(doc => {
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
  
  let refreshed = 0;
  let failed = 0;
  let skipped = 0;
  
  // Platforms that use lastSyncAt for expiration (access tokens expire in hours, not days)
  // These platforms set expiresAt to 1 year for tracking, so the daysAhead check would always skip them
  const usesLastSyncAt = new Set(['x', 'youtube', 'google_business']);

  for (const account of accounts) {
    // Guarded. `needsTokenRefresh` THROWS for any non-X/YouTube platform with a
    // missing `expiresAt`, and this loop used to call it bare — so one
    // malformed document aborted the run for every account after it, silently,
    // with the cron still reporting a completed run.
    let due: boolean;
    try {
      due = needsTokenRefresh(account);
    } catch (error) {
      // error-reporting: log-only — a malformed account document is a product
      // outcome for this job, and the run must continue for everyone else
      console.error(
        `Skipping ${account.platform} account ${account.id}: ${error instanceof Error ? error.message : error}`,
      );
      skipped++;
      continue;
    }
    if (!due) {
      skipped++;
      continue;
    }

    // Already settled: only the user can fix it, so retrying is noise.
    //
    // The health-check cron has always refused to refresh anything in this
    // state; this job never learned the same rule, so accounts with no stored refresh token
    // were attempted every night for a guaranteed instant
    // failure. Combined with `markUnrefreshable` above, an account produces
    // exactly ONE `no_refresh_token` point — the transition, which is the event
    // worth seeing — and is then quiet.
    if (account.tokenHealthStatus === 'needs_reconnection') {
      skipped++;
      continue;
    }

    // For platforms that use lastSyncAt (X, YouTube), needsTokenRefresh() already
    // checks if the access token is stale, so skip the expiresAt/daysAhead check
    if (!usesLastSyncAt.has(account.platform)) {
      // Check if token expires within the specified days
      if (!account.expiresAt) {
        console.warn(`Account ${account.id} (${account.platform}) missing expiresAt, skipping refresh`);
        skipped++;
        continue;
      }

      const expiresAt = account.expiresAt instanceof Date
        ? account.expiresAt
        : (account.expiresAt as { toDate: () => Date }).toDate();

      const daysUntilExpiry = (expiresAt.getTime() - Date.now()) / (24 * 60 * 60 * 1000);
      if (daysUntilExpiry > daysAhead) {
        skipped++;
        continue;
      }
    }
    
    // Attempt to refresh
    const result = await refreshAccountToken(account);
    
    if (result.success) {
      refreshed++;
    } else {
      failed++;
    }
    
    results.push({
      accountId: account.id,
      ownerId: account.ownerId,
      platform: account.platform,
      accountName: account.accountName,
      success: result.success,
      error: result.error,
    });
  }
  
  return {
    total: accounts.length,
    refreshed,
    failed,
    skipped,
    results,
  };
}
