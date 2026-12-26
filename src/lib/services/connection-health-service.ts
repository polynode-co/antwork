import { getAdminDb } from '@/lib/firebase-admin';
import { reportServerError } from '@/lib/server-error-reporting';
import { forEachAccount } from '@/lib/socials/for-each-account';
import { isSeededAccount } from '@/lib/socials/seeded-accounts';
import { LINKEDIN_API_VERSION } from '@/lib/platforms/linkedin/api-version';
import { Timestamp } from 'firebase-admin/firestore';
import type { SocialAccount } from '@/types/database';
import { isXTokenExpired } from '@/lib/platforms/x/token';
import { hasRefreshTokenCeiling } from '@/lib/socials/refresh-token-ceiling';
import { isBlueskyAccessExpired, pdsUrlFor } from '@/lib/platforms/bluesky/token';
import { isWebhookAlive } from '@/lib/platforms/discord/api';
import { instanceUrlFor, tokenFor, verifyCredentials } from '@/lib/platforms/mastodon/api';
import { checkChannelAccess } from '@/lib/platforms/telegram/api';
import { SLACK_DEAD_TOKEN_CODES, SlackPublishError, slackIdentity } from '@/lib/platforms/slack/api';
import { legacySlackUpgrade } from '@/lib/platforms/slack/channels';
import { BUSINESS_INFORMATION_BASE, GoogleBusinessApiError, googleBusinessAccountRequest } from '@/lib/platforms/google-business/api';
import { FACEBOOK_GRAPH_HOST, INSTAGRAM_UNIFIED_GRAPH_VERSION, isUnifiedLogin } from '@/lib/platforms/instagram/graph-host';
import { isFacebookCheckpoint, isInstagramCheckpoint } from '@/lib/platforms/common/error-parser';
import { announceFacebookTokenRevoked, facebookRevokedTokenReason } from '@/lib/platforms/facebook/token-revoked';

const adminDb = getAdminDb();

/**
 * Health check result
 */
export interface HealthCheckResult {
  accountId: string;
  platform: string;
  accountName: string;
  isHealthy: boolean;
  tokenHealthStatus: 'healthy' | 'expiring_soon' | 'expired' | 'needs_reconnection';
  error?: string;
  lastSuccessfulCall?: Date;
  /** The platform's code when it revoked the token for good (`190/460` on Facebook). */
  revoked?: string;
}

/**
 * Perform lightweight API call to validate token
 * Each platform has a different endpoint for this
 *
 * `{ revoked }` is the platform saying the token is dead for good (today only
 * Facebook's code 190, `facebookRevokedTokenReason`), which no date can soften.
 */
async function validateTokenWithAPI(account: SocialAccount): Promise<boolean | { revoked: string }> {
  if (!account.accessToken) {
    return false;
  }
  
  try {
    switch (account.platform) {
      case 'linkedin': {
        // Get user profile - use /v2/me endpoint (same as callback) with LinkedIn-Version header
        const response = await fetch('https://api.linkedin.com/v2/me', {
          headers: {
            'Authorization': `Bearer ${account.accessToken}`,
            'LinkedIn-Version': LINKEDIN_API_VERSION,
          },
        });
        
        if (!response.ok) {
          // error-reporting: log-only — reads the error body for the health
          // report; the fallback string is itself a valid diagnosis.
          const errorText = await response.text().catch(() => 'Unable to read error response');
          let errorData: { error?: string; error_description?: string; message?: string } = {};
          
          // Try to parse error as JSON
          try {
            errorData = JSON.parse(errorText) as { error?: string; error_description?: string; message?: string };
          } catch {
            // error-reporting: log-only — probes a value that may not be JSON;
            // the fallback below handles it
            // If not JSON, use raw text
            errorData = { message: errorText };
          }
          
          console.error(`LinkedIn token validation failed for account ${account.accountName} [accountId: ${account.id}]:`, {
            status: response.status,
            statusText: response.statusText,
            error: errorData.error,
            errorDescription: errorData.error_description,
            message: errorData.message,
            rawResponse: errorText.substring(0, 500), // Limit response length
          });
        }
        
        return response.ok;
      }
      
      case 'x': {
        // X access tokens expire in 2 hours. Don't refresh here — that rotates the
        // refresh token and can cause race conditions with the refresh-tokens cron.
        // If the access token is expired, report as unhealthy and let the health-check
        // handler (or refresh-tokens cron) handle the refresh properly.
        if (isXTokenExpired(account) && account.refreshToken) {
          // Token is expired but has refresh token — mark as needing refresh (not broken)
          return false;
        }

        // No `/2/users/me` probe. X bills every user read ($0.010), and this ran
        // daily for every connected X account whatever its plan, to learn
        // something the next publish and the token refresh already find out: a
        // revoked token fails both, loudly. An unexpired token counts as healthy.
        return true;
      }
      
      case 'facebook': {
        // Get user info
        const response = await fetch(
          `https://graph.facebook.com/v21.0/me?access_token=${account.accessToken}`,
        );
        if (response.ok) return true;
        // Meta's checkpoint on the login behind the Page (`isFacebookCheckpoint`,
        // #3619) is not a dead token: it works again once the owner clears the
        // notice on facebook.com, and a reconnect does nothing. Left healthy, as
        // the Instagram checkpoint is; the publish that meets it marks the hold.
        let body = '';
        try {
          body = await response.text();
        } catch {
          // error-reporting: log-only — an unreadable body is simply not the checkpoint; the probe failed either way
        }
        if (isFacebookCheckpoint(body)) {
          console.warn(`[health] Facebook checkpoint on ${account.id}: left healthy, the owner clears it on facebook.com`);
          return true;
        }
        // Code 190 (no subcode, 460, 463, 467, 492): the Page token is revoked
        // and nothing refreshes it. Judged on its own below, so the one-year
        // tracking `expiresAt` cannot leave it reading `healthy`.
        const revoked = facebookRevokedTokenReason(body);
        if (revoked) return { revoked };
        return false;
      }
      
      case 'instagram': {
        // Get user info
        const response = await fetch(
          `https://graph.instagram.com/me?fields=id,username&access_token=${account.accessToken}`,
        );
        return response.ok;
      }
      
      case 'threads': {
        // Get user profile - use /me endpoint with fields parameter (same as callback)
        const fields = 'id,username';
        const response = await fetch(
          `https://graph.threads.net/v1.0/me?fields=${fields}&access_token=${account.accessToken}`,
        );
        return response.ok;
      }
      
      case 'youtube': {
        // Get channel info
        const response = await fetch(
          `https://www.googleapis.com/youtube/v3/channels?part=id&mine=true&access_token=${account.accessToken}`,
        );
        return response.ok;
      }
      
      case 'tiktok': {
        // Get user info - TikTok requires fields parameter
        // Using minimal fields for validation
        const fields = ['open_id'].join(',');
        const response = await fetch(
          `https://open.tiktokapis.com/v2/user/info/?fields=${encodeURIComponent(fields)}`,
          {
            method: 'GET',
            headers: {
              'Authorization': `Bearer ${account.accessToken}`,
            },
          }
        );
        return response.ok;
      }
      
      case 'pinterest': {
        // Get user info (production API - standard access)
        const response = await fetch('https://api.pinterest.com/v5/user_account', {
          headers: {
            'Authorization': `Bearer ${account.accessToken}`,
          },
        });
        return response.ok;
      }
      
      case 'bluesky': {
        // The access JWT lives two hours, so most nights it has lapsed. Not
        // refreshed here, for X's reason: a refresh rotates the refresh JWT,
        // and two rotations racing (this, a publish) can retire the token the
        // other just stored. An unexpired refresh JWT (`expiresAt`, judged
        // below) is the connection; the next refresh finds out if it was
        // revoked, and flags it then.
        if (isBlueskyAccessExpired(account)) return true;
        const response = await fetch(`${pdsUrlFor(account)}/xrpc/com.atproto.server.getSession`, {
          headers: { Authorization: `Bearer ${account.accessToken}` },
        });
        return response.ok;
      }

      case 'discord':
        // `GET` on the webhook itself. Only Discord's 401/404 (deleted, or
        // its URL reset) reads as dead; a 5xx or a blip reads as alive.
        return await isWebhookAlive({ id: account.accountId, token: account.accessToken });
      case 'mastodon': {
        // Tokens do not expire; a revoked one (or a removed app) answers 401.
        // Through the SSRF guard, since the host is the user's own server.
        await verifyCredentials(instanceUrlFor(account), tokenFor(account));
        return true;
      }

      case 'google_business': {
        // Reads the location itself, so a Google user who no longer manages
        // it (403/404) reads as dead, not only a revoked token (401). Refreshes
        // the hour-long access token first when it is due. A 5xx or a blip
        // reads as alive.
        try {
          await googleBusinessAccountRequest(
            account,
            `${BUSINESS_INFORMATION_BASE}/locations/${encodeURIComponent(account.accountId)}?readMask=name`,
            'health check',
          );
          return true;
        } catch (error) {
          // error-reporting: log-only — the probe's answer, judged below
          if (error instanceof GoogleBusinessApiError) return ![401, 403, 404].includes(error.status);
          throw error;
        }
      }

      default:
        console.warn(`No health check endpoint defined for platform: ${account.platform} [accountId: ${account.id}]`);
        return true; // Assume healthy if we don't know how to check
    }
  } catch (error) {
    // error-reporting: log-only — an invalid or unrefreshable token is a product
    // outcome — the account is flagged for reconnection, not a defect here
    console.error(`Error validating token for ${account.platform} account ${account.accountName} [accountId: ${account.id}]:`, error);
    return false;
  }
}

/**
 * Check health of a single account.
 *
 * Two stages, because they answer different questions and the second must not
 * be skippable. `judgeAccountHealth` decides from the access token and a live
 * API probe, and returns from six different places; `applyRefreshTokenCeiling`
 * then applies the wall behind that token. Applying the ceiling at each of
 * those returns instead would mean one of them eventually forgets.
 */
export async function checkAccountHealth(account: SocialAccount): Promise<HealthCheckResult> {
  return holdReconnectionLatch(applyRefreshTokenCeiling(await judgeAccountHealth(account), account), account);
}

/**
 * An account already `needs_reconnection` stays there until it answers again.
 *
 * That state is written when the platform refused the refresh for good, and
 * both crons skip an account in it, so it is what keeps a dead connection to
 * one `social_account_token_expired` and one `account.needs_reconnect`. A
 * failed probe knows less than that refusal: X, YouTube and Google Business
 * answer `expired` for a lapsed access token that still has a refresh token
 * stored, which reopened the account to both crons and had them refuse it,
 * and report it, again every night. Only a probe that passes, or the user
 * reconnecting (the OAuth callback writes `healthy`), lifts it.
 *
 * On X and Bluesky a pass is not an answer from the platform: X is never read
 * (it bills reads), and Bluesky skips its probe once the access JWT lapses, so
 * both pass on dates alone, and X's failed refresh stamps `lastSyncAt` too.
 * Their refresh is the probe, so on them only a reconnect lifts the latch.
 */
const PASSES_WITHOUT_ASKING = new Set(['x', 'bluesky']);

function holdReconnectionLatch(result: HealthCheckResult, account: SocialAccount): HealthCheckResult {
  if (account.tokenHealthStatus !== 'needs_reconnection') return result;
  if (result.isHealthy && !PASSES_WITHOUT_ASKING.has(account.platform)) return result;
  result.isHealthy = false;
  result.tokenHealthStatus = 'needs_reconnection';
  result.error = result.error ?? 'The platform refused the refresh; the account must be reconnected';
  return result;
}

async function judgeAccountHealth(account: SocialAccount): Promise<HealthCheckResult> {
  const result: HealthCheckResult = {
    accountId: account.id,
    platform: account.platform,
    accountName: account.accountName,
    isHealthy: false,
    tokenHealthStatus: 'needs_reconnection',
  };

  if (account.platform === 'telegram') return judgeTelegramHealth(account, result);
  if (account.platform === 'slack') return judgeSlackHealth(account, result);
  if (account.platform === 'instagram' && isUnifiedLogin(account)) return judgeInstagramUnifiedHealth(account, result);
  
  // Check if account has access token
  if (!account.accessToken) {
    result.error = 'No access token found';
    result.tokenHealthStatus = 'needs_reconnection';
    return result;
  }

  // Check expiration first - required field
  if (!account.expiresAt) {
    result.tokenHealthStatus = 'needs_reconnection';
    result.error = 'Token expiration date is missing';
    return result;
  }
  
  const expiresAt = account.expiresAt instanceof Date 
    ? account.expiresAt 
    : (account.expiresAt as { toDate: () => Date }).toDate();
  
  const now = new Date();
  const daysUntilExpiry = (expiresAt.getTime() - now.getTime()) / (24 * 60 * 60 * 1000);
  
  // Check if token has actually expired based on expiration date
  const isActuallyExpired = expiresAt <= now;
  
  // Validate token with API call
  const isValid = await validateTokenWithAPI(account);

  // Revoked for good: only a reconnect helps, whatever `expiresAt` says.
  if (typeof isValid === 'object') {
    result.error = `${account.platform} revoked the token (${isValid.revoked}); the account must be reconnected`;
    result.tokenHealthStatus = 'needs_reconnection';
    result.revoked = isValid.revoked;
    return result;
  }

  // If API validation fails, check expiration date to determine correct status
  if (!isValid) {
    result.error = 'Token validation failed';
    
    // If token is actually expired (past expiration date), mark as expired
    if (isActuallyExpired) {
      result.tokenHealthStatus = 'expired';
      return result;
    }
    
    // If expiration date is in the future but API validation failed,
    // this could be a temporary API issue or token revocation
    // Instagram and Threads used to be condemned here on the belief that they
    // "can't refresh tokens". They can — `ig_refresh_token` / `th_refresh_token`
    // take the current access token and return a fresh one. The belief was the
    // same one that made `refreshAccountToken` skip them entirely.
    //
    // It mattered because `needs_reconnection` is a one-way latch: the
    // health-check cron refuses to refresh anything already in that state, so a
    // single failed probe against graph.instagram.com — a blip, a rate limit —
    // permanently condemned an account whose token was still valid and still
    // refreshable. They now fall through to the ordinary date-based judgement
    // below, which is what every other refreshable platform gets.

    // For platforms that use lastSyncAt (X, YouTube), the fake expiresAt (1 year)
    // doesn't reflect actual token validity. If API validation failed after a
    // proactive refresh attempt, the token is genuinely expired.
    if (account.platform === 'x' || account.platform === 'youtube' || account.platform === 'google_business') {
      result.tokenHealthStatus = account.refreshToken ? 'expired' : 'needs_reconnection';
      return result;
    }

    // A Discord probe fails only on a definite "this webhook is gone", and
    // nothing refreshes a webhook: only a new URL brings it back.
    if (account.platform === 'discord') {
      result.tokenHealthStatus = 'needs_reconnection';
      return result;
    }

    // For other platforms, determine status based on expiration date
    if (daysUntilExpiry <= expiringSoonThresholdDays(account.platform)) {
      result.tokenHealthStatus = 'expiring_soon';
    } else {
      result.tokenHealthStatus = 'healthy';
    }
    // Still mark as unhealthy since API validation failed
    return result;
  }
  
  // API validation passed - determine status based on expiration date
  //
  // Except Facebook. Its `expiresAt` is a one-year tracking value: page tokens
  // minted from a long-lived user token do not expire (see the Facebook
  // callback), and nothing can refresh them. Judging that date condemned a
  // working page on day 365 and blocked its publishing, which is the 60-day
  // bug the callback fixed, moved to a year. The probe that just passed is
  // the only real signal.
  //
  // And Discord: a webhook never expires, so its `expiresAt` is a placeholder
  // the connect route writes far out; the probe is the whole answer.
  if (account.platform === 'facebook' || account.platform === 'discord') {
    result.tokenHealthStatus = 'healthy';
  } else if (isActuallyExpired) {
    result.tokenHealthStatus = 'expired';
    result.error = 'Token has expired';
    return result;
  } else if (daysUntilExpiry <= expiringSoonThresholdDays(account.platform)) {
    result.tokenHealthStatus = 'expiring_soon';
  } else {
    result.tokenHealthStatus = 'healthy';
  }
  
  result.isHealthy = true;
  result.lastSuccessfulCall = new Date();
  
  return result;
}

/**
 * A Telegram channel or group has no token of its own: it publishes through
 * Antwork's bot. Healthy is "the bot can still post there" (an administrator
 * with Post messages in a channel, a member that may send in a group), asked
 * of Telegram (`getChat` + `getChatMember`). The bot losing
 * the channel, its admin role or the right is `needs_reconnection`, which
 * only the channel owner can fix. A Telegram outage or our own token failing
 * is not the account's fault, so it leaves the account healthy.
 */
async function judgeTelegramHealth(account: SocialAccount, result: HealthCheckResult): Promise<HealthCheckResult> {
  try {
    const access = await checkChannelAccess(account.accountId);
    if (!access.ok) {
      result.error = `Telegram bot cannot post to the chat: ${access.problem}`;
      return result;
    }
    // A group Telegram upgraded to a supergroup lives on under a new id.
    if (account.id && String(access.chat.id) !== String(account.accountId)) {
      await adminDb.collection('social_accounts').doc(account.id).update({ accountId: String(access.chat.id) });
    }
  } catch (error) {
    // error-reporting: log-only — Telegram or our bot token failing says
    // nothing about this channel; the next publish finds out either way
    console.warn(`[health] Telegram probe failed for ${account.id}:`, error instanceof Error ? error.message : error);
  }
  result.isHealthy = true;
  result.tokenHealthStatus = 'healthy';
  result.lastSuccessfulCall = new Date();
  return result;
}

/**
 * Instagram on Unified Login: a Business Integration System User token, which
 * never expires and has no refresh, so its `expiresAt` is a tracking value and
 * the probe is the whole answer. The probe reads the IG account itself on
 * graph.facebook.com (`/me` there is the system user, not the account).
 *
 * Dead, `needs_reconnection`: Meta's invalid-token answer (code 190, the user
 * removed the app from their business portfolio or moved the account to
 * another one) or "object does not exist" (100/33, the account is no longer
 * shared with the app). Instagram's checkpoint is also a 190, but the token
 * works again once the owner clears it, so it is left healthy, as on
 * Instagram Login. Anything else (an outage, a rate limit) says nothing about
 * the token.
 */
async function judgeInstagramUnifiedHealth(account: SocialAccount, result: HealthCheckResult): Promise<HealthCheckResult> {
  if (!account.accessToken || !account.accountId) {
    result.error = 'No access token found';
    return result;
  }
  try {
    const res = await fetch(
      `${FACEBOOK_GRAPH_HOST}/${INSTAGRAM_UNIFIED_GRAPH_VERSION}/${encodeURIComponent(account.accountId)}?fields=id&access_token=${encodeURIComponent(account.accessToken)}`,
    );
    if (!res.ok) {
      const body = await res.text();
      let error: { code?: number; error_subcode?: number; message?: string } | undefined;
      try {
        error = (JSON.parse(body) as { error?: typeof error }).error;
      } catch {
        // error-reporting: log-only — a non-JSON body is not one of Meta's token answers
        error = undefined;
      }
      const checkpoint = isInstagramCheckpoint(error?.message ?? '');
      const dead = (error?.code === 190 && !checkpoint) || (error?.code === 100 && error.error_subcode === 33);
      if (dead) {
        result.error = `Instagram Unified Login token no longer works: ${error?.code}${error?.error_subcode ? `/${error.error_subcode}` : ''}`;
        return result;
      }
      console.warn(`[health] Instagram Unified Login probe answered ${res.status} for ${account.id}`);
    }
  } catch (error) {
    // error-reporting: log-only — Meta being unreachable says nothing about
    // the token; the next publish finds out either way
    console.warn(`[health] Instagram Unified Login probe failed for ${account.id}:`, error instanceof Error ? error.message : error);
  }
  result.isHealthy = true;
  result.tokenHealthStatus = 'healthy';
  result.lastSuccessfulCall = new Date();
  return result;
}

/**
 * A Slack channel publishes with the connecting person's user token, which
 * does not expire (token rotation is off) but dies when they revoke the app,
 * leave the Slack workspace or are deactivated. Healthy is `auth.test`
 * answering; Slack's dead-token codes are `needs_reconnection`. Anything
 * else (an outage, a rate limit) says nothing about the token and leaves it
 * healthy. Losing the channel itself is the publisher's refusal, with advice.
 */
async function judgeSlackHealth(account: SocialAccount, result: HealthCheckResult): Promise<HealthCheckResult> {
  if (!account.accessToken) {
    result.error = 'No access token found';
    return result;
  }
  try {
    await slackIdentity(account.accessToken);
  } catch (error) {
    // error-reporting: log-only — a dead token is the account's outcome
    // (needs_reconnection); Slack being unreachable says nothing about the
    // token, and the next publish finds out either way
    if (error instanceof SlackPublishError && SLACK_DEAD_TOKEN_CODES.has(error.code)) {
      result.error = `Slack token no longer works: ${error.code}`;
      return result;
    }
    console.warn(`[health] Slack probe failed for ${account.id}:`, error instanceof Error ? error.message : error);
  }
  // A pre-2026-11-05 per-channel account takes the workspace shape (its
  // channel becomes the default), keeping its id. Best effort: until it
  // lands, `channels.ts` reads the old shape the same way.
  const upgrade = legacySlackUpgrade(account);
  if (upgrade && account.id) {
    try {
      await adminDb.collection('social_accounts').doc(account.id).update(upgrade);
    } catch (error) {
      // error-reporting: log-only — retried by the next night's check
      console.warn(`[health] Slack account ${account.id} upgrade failed:`, error instanceof Error ? error.message : error);
    }
  }
  result.isHealthy = true;
  result.tokenHealthStatus = 'healthy';
  result.lastSuccessfulCall = new Date();
  return result;
}

/**
 * A working access token still cannot outlive the refresh token behind it.
 *
 * LinkedIn and Pinterest roll `expiresAt` forward on every refresh, so the
 * judgement above sees ~60 days of runway indefinitely and answers `healthy`
 * right up to the day the one-year refresh token dies. The account then fails
 * to refresh and flips straight to `needs_reconnection`, with the first warning
 * arriving after the fact.
 *
 * This is the only place that knows the wall exists, so it only ever makes the
 * verdict worse, never better: an account already `expired` or
 * `needs_reconnection` for its own reasons stays that way.
 */
function applyRefreshTokenCeiling(
  result: HealthCheckResult,
  account: SocialAccount,
): HealthCheckResult {
  const ceiling = account.refreshTokenExpiresAt;
  if (!ceiling || !hasRefreshTokenCeiling(account.platform)) {
    return result;
  }

  const ceilingDate = ceiling instanceof Date
    ? ceiling
    : (ceiling as { toDate: () => Date }).toDate();
  const daysLeft = (ceilingDate.getTime() - Date.now()) / (24 * 60 * 60 * 1000);

  if (daysLeft <= 0) {
    // Past the wall. No refresh can succeed, so this is the user's to fix.
    result.isHealthy = false;
    result.tokenHealthStatus = 'needs_reconnection';
    result.error = result.error ?? 'Refresh token has expired; the account must be reconnected';
    return result;
  }

  if (
    daysLeft <= IMMOVABLE_DEADLINE_WARN_DAYS &&
    result.tokenHealthStatus === 'healthy'
  ) {
    result.tokenHealthStatus = 'expiring_soon';
  }

  return result;
}

/**
 * Days before the ACCESS token's `expiresAt` at which a connection is flagged
 * `expiring_soon`, which puts a Reconnect prompt on Home, Connections and the
 * sidebar.
 *
 * The badge must open only after the nightly refresher has had its chance. It
 * renews tokens from 7 days out (`refreshExpiringTokens(daysAhead = 7)`), so a
 * badge wider than that asks the user to do by hand what the system is about
 * to do on its own. It was 30 for every platform but three, which on LinkedIn
 * meant "Reconnect" for days 30 to 53 of every 60-day token, and on Pinterest,
 * whose access token lives about 30 days, meant "Reconnect" permanently. On
 * 2026-10-12 a user reconnected two healthy LinkedIn accounts because of it,
 * four days before the refresher would have renewed both.
 *
 * Unattended platforms get 2 days: the refresher has had five nightly attempts
 * first, so a badge now means refreshing is genuinely failing.
 *
 * TikTok is the exception because its `expiresAt` is not an access token: it
 * is pinned to the one-year refresh token, which no refresh moves, so it is a
 * real deadline and gets the deadline window.
 */
const UNATTENDED_REFRESH_WARN_DAYS = 2;

/**
 * Days before a deadline no refresh can move (LinkedIn/Pinterest's one-year
 * refresh token, TikTok's `expiresAt`) at which the user is told to reconnect.
 * Matches the health-check cron's `social_account_token_expiring` email.
 */
const IMMOVABLE_DEADLINE_WARN_DAYS = 30;

function expiringSoonThresholdDays(platform: string): number {
  if (platform === 'tiktok') return IMMOVABLE_DEADLINE_WARN_DAYS;
  return UNATTENDED_REFRESH_WARN_DAYS;
}

/**
 * Check health of all active accounts
 */
export async function checkAllAccountsHealth(): Promise<{
  total: number;
  healthy: number;
  unhealthy: number;
  results: HealthCheckResult[];
}> {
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
      refreshTokenExpiresAt: data.refreshTokenExpiresAt?.toDate(),
      lastHealthCheckAt: data.lastHealthCheckAt?.toDate(),
    } as SocialAccount;
  });
  
  const results: HealthCheckResult[] = [];
  let healthy = 0;
  let unhealthy = 0;
  
  const errors = await forEachAccount(accounts, async (account) => {
    const healthCheck = await checkAccountHealth(account);
    results.push(healthCheck);
    
    // Update account with health status
    // Note: Don't update isActive here - let the refresh logic handle it after refresh attempts
    const accountRef = adminDb.collection('social_accounts').doc(account.id);
    await accountRef.update({
      tokenHealthStatus: healthCheck.tokenHealthStatus,
      lastHealthCheckAt: Timestamp.now(),
      // A connection that answers its platform is not dead, so the run of
      // unrecoverable sweeps that silenced its warning ends here. Written on
      // the healthy path only: the unhealthy path cannot increment from here,
      // because whether the user is the only remedy is not known until the
      // cron has tried to refresh. That lives in api/cron/health-check.
      ...(healthCheck.isHealthy ? { unrecoverableSweeps: 0 } : {}),
    });

    // A Page token Facebook revoked, newly found: the webhook, Slack notice
    // and `social_account_token_expired`, once. The reconnect email is the
    // `social_account_token_expiring` the health-check cron emits next.
    if (
      account.platform === 'facebook' &&
      healthCheck.revoked &&
      account.tokenHealthStatus !== 'needs_reconnection'
    ) {
      try {
        await announceFacebookTokenRevoked(account, healthCheck.revoked);
      } catch (error) {
        // error-reporting: log-only — the status above is written; the
        // cron's reconnect email does not depend on this announcement.
        console.warn(`[health] could not announce revoked Facebook token on ${account.id}:`, error instanceof Error ? error.message : error);
      }
    }

    if (healthCheck.isHealthy) {
      healthy++;
    } else {
      unhealthy++;
    }
  });

  // One account whose check threw does not cost the others theirs. Reported
  // once per run, not per account; a run that checked nobody is a failed run.
  if (errors.length > 0) {
    if (healthy + unhealthy === 0) throw errors[0];
    await reportServerError(errors[0], 'cron.health_check.check', { failed: errors.length });
  }

  return {
    total: accounts.length,
    healthy,
    unhealthy,
    results,
  };
}


