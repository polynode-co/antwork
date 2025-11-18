import { getAdminDb, admin, canSignUrls } from '@/lib/firebase-admin';
import type { ScheduledPost, SocialAccount, PlatformError } from '@/types/database';

const adminDb = getAdminDb();

/**
 * Construct platform-specific URLs from post IDs and account information
 */
export function constructPlatformUrl(
  platform: string,
  postId: string,
  account: SocialAccount,
  subreddit?: string
): string | undefined {
  switch (platform) {
    case 'x':
    case 'twitter':
      // X/Twitter URL format: https://x.com/username/status/tweetId
      // We need the username from account
      if (account.accountHandle) {
        const username = account.accountHandle.replace('@', '');
        return `https://x.com/${username}/status/${postId}`;
      }
      return `https://x.com/i/web/status/${postId}`;
    
    case 'linkedin':
      // LinkedIn URL format: https://www.linkedin.com/feed/update/{postId}
      return `https://www.linkedin.com/feed/update/${postId}`;
    
    case 'facebook':
      // Facebook URL format: https://www.facebook.com/{pageId}/posts/{postId}
      if (account.facebookPageId) {
        return `https://www.facebook.com/${account.facebookPageId}/posts/${postId}`;
      }
      // Fallback: use account ID
      return `https://www.facebook.com/${account.accountId}/posts/${postId}`;
    
    case 'threads':
      // Threads URL format: https://www.threads.net/@username/post/{postId}
      // Threads uses Instagram username, so check accountHandle first, then fallback to accountName
      const threadsUsername = account.accountHandle?.replace('@', '') || account.accountName?.replace('@', '');
      if (threadsUsername) {
        return `https://www.threads.net/@${threadsUsername}/post/${postId}`;
      }
      // Last resort: try to extract from accountId if it's a username
      return `https://www.threads.net/post/${postId}`;
    
    case 'youtube':
      // YouTube Shorts URL format: https://www.youtube.com/shorts/{videoId}
      return `https://www.youtube.com/shorts/${postId}`;
    
    case 'instagram':
      // Instagram URL format: https://www.instagram.com/p/{shortcode}/
      // postId from Instagram API is usually the shortcode already
      // If it's an ID, we might need to convert it, but typically it's the shortcode
      return `https://www.instagram.com/p/${postId}/`;
    
    case 'reddit':
      // Reddit URL format: https://www.reddit.com/r/{subreddit}/comments/{postId}/
      // Post ID format is usually like "t3_xxxxx" or just "xxxxx"
      const cleanPostId = postId.replace('t3_', '');
      // Use provided subreddit or fallback to account name or user profile
      const redditSubreddit = subreddit || (account.accountName ? `u_${account.accountName}` : 'user');
      return `https://www.reddit.com/r/${redditSubreddit}/comments/${cleanPostId}/`;
    
    case 'tiktok':
      // TikTok URL format: https://www.tiktok.com/@username/video/{videoId}
      if (account.accountHandle) {
        const username = account.accountHandle.replace('@', '');
        return `https://www.tiktok.com/@${username}/video/${postId}`;
      }
      return undefined;
    
    case 'pinterest':
      // Pinterest URL format: https://www.pinterest.com/pin/{pinId}
      return `https://www.pinterest.com/pin/${postId}`;
    
    default:
      return undefined;
  }
}

/**
 * Parse error and generate actionable advice based on platform and error type
 */
export function parsePlatformError(
  error: unknown,
  platform: string,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _accountName?: string // Reserved for future use
): PlatformError {
  const errorMessage = error instanceof Error ? error.message : String(error);
  let statusCode: number | undefined;
  let actionableAdvice = 'Please contact support if this issue persists.';

  // Try to extract status code from error message
  const statusCodeMatch = errorMessage.match(/\((\d{3})\)/);
  if (statusCodeMatch) {
    statusCode = parseInt(statusCodeMatch[1], 10);
  }

  // Parse error message to determine actionable advice
  const lowerError = errorMessage.toLowerCase();

  // Check for validation errors first (can come with 403 status codes)
  const isValidationError = lowerError.includes('validation error') || 
    lowerError.includes('image is too small') ||
    lowerError.includes('image too small') ||
    (lowerError.includes('media') && (lowerError.includes('too small') || lowerError.includes('invalid format')));

  // Content validation errors (400, 422, or 403 with validation message)
  if (isValidationError || statusCode === 400 || statusCode === 422 || (statusCode === 403 && isValidationError) || lowerError.includes('invalid') || lowerError.includes('validation')) {
    if (lowerError.includes('duplicate')) {
      actionableAdvice = `This content appears to be a duplicate. ${platform} may have already posted similar content recently.`;
    } else if (lowerError.includes('length') || lowerError.includes('character')) {
      actionableAdvice = `Your post content doesn't meet ${platform}'s length requirements. Please adjust your content.`;
    } else if (lowerError.includes('media') || lowerError.includes('image') || lowerError.includes('video') || lowerError.includes('too small')) {
      actionableAdvice = `There's an issue with your media files. Please check that your media files are in a supported format and within size limits.`;
    } else {
      actionableAdvice = `Your post content doesn't meet ${platform}'s requirements. Please review and adjust your content.`;
    }
  }
  // Authentication errors (401, 403) - but not validation errors
  else if (((statusCode === 401 || statusCode === 403) && !isValidationError) || lowerError.includes('unauthorized') || lowerError.includes('auth error')) {
    if (lowerError.includes('token') && (lowerError.includes('expired') || lowerError.includes('refresh'))) {
      actionableAdvice = `Your ${platform} access token has expired. Please reconnect your ${platform} account in Settings > Social Connections.`;
    } else if (lowerError.includes('missing scopes') || lowerError.includes('missing permissions')) {
      actionableAdvice = `Your ${platform} account needs additional permissions. Please disconnect and reconnect your account to grant the required permissions.`;
    } else {
      actionableAdvice = `Authentication failed for ${platform}. Please reconnect your ${platform} account in Settings > Social Connections.`;
    }
  }
  // Rate limiting (429)
  else if (statusCode === 429 || lowerError.includes('rate limit')) {
    actionableAdvice = `${platform} is temporarily limiting requests due to high usage. Please wait a few minutes and try again.`;
  }
  // Server errors (500, 502, 503)
  else if (statusCode === 500 || statusCode === 502 || statusCode === 503 || lowerError.includes('server error')) {
    actionableAdvice = `${platform}'s servers are experiencing issues. Please try again in a few minutes. If the problem persists, contact support.`;
  }
  // Network/timeout errors
  else if (lowerError.includes('timeout') || lowerError.includes('network') || lowerError.includes('connection')) {
    actionableAdvice = `Connection issue with ${platform}. Please check your internet connection and try again.`;
  }
  // Not found errors (404)
  else if (statusCode === 404 || lowerError.includes('not found')) {
    actionableAdvice = `The ${platform} account or resource was not found. Please verify your account connection in Settings.`;
  }
  // X-specific errors
  else if (platform === 'x' || platform === 'twitter') {
    if (lowerError.includes('reconnect') || lowerError.includes('invalid token') || lowerError.includes('refresh token') || lowerError.includes('needs to be reconnected')) {
      actionableAdvice = 'Your X account needs to be reconnected. The authentication token has expired or been revoked. Please go to Social Media settings and reconnect your X account.';
    } else if (lowerError.includes('media')) {
      actionableAdvice = 'X media upload failed. Please ensure your media files are under 5MB (images) or 512MB (videos) and in supported formats.';
    } else if (lowerError.includes('duplicate')) {
      actionableAdvice = 'This tweet appears to be a duplicate. X may have already posted similar content recently.';
    }
  }
  // Reddit-specific errors
  else if (platform === 'reddit') {
    if (lowerError.includes('subreddit') || lowerError.includes('subreddit was not found')) {
      actionableAdvice = 'The specified subreddit was not found or you don\'t have permission to post there. Please check the subreddit name or post to your profile.';
    } else if (lowerError.includes('forbidden') || lowerError.includes('403')) {
      actionableAdvice = 'You don\'t have permission to post to this subreddit. Please check the subreddit rules or try posting to your profile.';
    }
  }
  // LinkedIn-specific errors
  else if (platform === 'linkedin') {
    if (lowerError.includes('duplicate')) {
      actionableAdvice = 'This content appears to be a duplicate. LinkedIn may have already posted similar content recently.';
    } else if (lowerError.includes('permission') || lowerError.includes('access')) {
      actionableAdvice = 'You don\'t have permission to post. Please check your LinkedIn account permissions and try reconnecting.';
    }
  }

  // Build error object, only including statusCode if it's defined (Firestore doesn't allow undefined)
  const platformError: PlatformError = {
    status: 'failed',
    errorMessage: errorMessage.length > 200 ? errorMessage.substring(0, 200) + '...' : errorMessage,
    actionableAdvice,
  };
  
  if (statusCode !== undefined) {
    platformError.statusCode = statusCode;
  }
  
  return platformError;
}

/**
 * Refresh X access token using refresh token
 * Updates the account object with the new token
 */
async function refreshXToken(account: SocialAccount): Promise<string> {
  if (!account.refreshToken) {
    throw new Error('No refresh token available for X account. Please reconnect your account.');
  }

  const basicAuth = Buffer.from(
    `${process.env.X_CLIENT_ID}:${process.env.X_CLIENT_SECRET}`
  ).toString('base64');

  // X API requires redirect_uri to match the original OAuth callback URL
  const redirectUri = `${process.env.NEXT_PUBLIC_APP_URL}/api/socials/x/callback`;

  const tokenResp = await fetch('https://api.x.com/2/oauth2/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Authorization': `Basic ${basicAuth}`,
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: account.refreshToken,
      redirect_uri: redirectUri, // X API requires this to match the original callback URL
    }),
  });

  if (!tokenResp.ok) {
    const errorText = await tokenResp.text();
    let errorData: { error?: string; error_description?: string } = {};
    
    try {
      errorData = JSON.parse(errorText);
    } catch {
      // If not JSON, use the raw text
    }
    
    console.error('X token refresh failed:', {
      status: tokenResp.status,
      statusText: tokenResp.statusText,
      error: errorText,
      accountId: account.id,
      accountName: account.accountName
    });
    
    // Only clear tokens if the refresh token itself is confirmed invalid (not just access token)
    // X API returns specific errors for invalid refresh tokens
    if (tokenResp.status === 400 || tokenResp.status === 401) {
      const isInvalidRefreshToken = errorData.error === 'invalid_grant' || 
                                    (errorData.error === 'invalid_request' && 
                                     (errorText.includes('refresh_token') || 
                                      errorText.includes('Value passed for the token was invalid')));
      
      if (isInvalidRefreshToken) {
        console.error(`⚠️ X refresh token is permanently invalid for account ${account.accountName}. Account needs reconnection.`);
        
        // Only clear tokens if refresh token is confirmed invalid
        // Don't mark as inactive immediately - let user try to reconnect
        try {
          const accountRef = adminDb.collection('social_accounts').doc(account.id);
          await accountRef.update({
            refreshToken: admin.firestore.FieldValue.delete(),
            accessToken: admin.firestore.FieldValue.delete(),
            expiresAt: admin.firestore.FieldValue.delete(),
            // Don't set isActive to false - user might reconnect soon
            lastSyncAt: admin.firestore.FieldValue.serverTimestamp(),
          });
        } catch (updateError) {
          console.error('Failed to clear invalid X token from database:', updateError);
        }
        
        throw new Error(`X account needs to be reconnected. The refresh token has expired or been revoked. Please reconnect your X account in the social media settings.`);
      }
      
      // For other 400/401 errors that aren't refresh token issues, throw but don't clear tokens
      // This might be a temporary issue or configuration problem
      console.warn(`X token refresh returned ${tokenResp.status}, but refresh token may still be valid. Error: ${errorText}`);
    }
    
    throw new Error(`Failed to refresh X token: ${errorText}`);
  }

  const tokenData = await tokenResp.json() as {
    access_token: string
    refresh_token?: string
    expires_in?: number
    scope?: string
    token_type: 'bearer'
  };

  // Update account in Firestore with new tokens
  // IMPORTANT: X API may rotate refresh tokens, so always save the new refresh_token if provided
  const accountRef = adminDb.collection('social_accounts').doc(account.id);
  const updateData: Record<string, unknown> = {
    accessToken: tokenData.access_token,
    isActive: true, // Ensure account is marked as active after successful refresh
    lastSyncAt: admin.firestore.FieldValue.serverTimestamp(), // Update lastSyncAt to track when token was refreshed
  };

  // Always update refresh token if provided (X may rotate it)
  if (tokenData.refresh_token) {
    updateData.refreshToken = tokenData.refresh_token;
    console.log(`✓ X refresh token rotated for account: ${account.accountName}`);
  } else {
    // If no new refresh token provided, keep the existing one
    console.log(`ℹ️ X API did not return new refresh token, keeping existing one for account: ${account.accountName}`);
  }

  // X access tokens expire in 2 hours, but refresh tokens don't expire
  // Since we have auto-refresh, set expiresAt to a long time (1 year) for tracking
  // The actual access token will be refreshed automatically before it expires
  if (account.refreshToken || tokenData.refresh_token) {
    // We have a refresh token, so set long expiration (1 year) since we can always refresh
    const expiresAt = admin.firestore.Timestamp.fromDate(
      new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)
    );
    updateData.expiresAt = expiresAt;
    console.log(`X access token refreshed (expires in ${tokenData.expires_in || 7200} seconds / ${((tokenData.expires_in || 7200) / 3600).toFixed(1)} hours). Refresh token valid indefinitely - expiresAt set to 1 year for tracking.`);
  } else if (tokenData.expires_in) {
    // No refresh token, use actual expiration
    const expiresAt = admin.firestore.Timestamp.fromDate(
      new Date(Date.now() + tokenData.expires_in * 1000)
    );
    updateData.expiresAt = expiresAt;
    console.log(`⚠️ X token refreshed but no refresh token available. Token expires in ${tokenData.expires_in} seconds (${(tokenData.expires_in / 3600).toFixed(1)} hours).`);
  }

  await accountRef.update(updateData);
  console.log(`✓ Refreshed X token for account: ${account.accountName}`);

  // Update the account object with new token for immediate use
  account.accessToken = tokenData.access_token;
  if (tokenData.refresh_token) {
    account.refreshToken = tokenData.refresh_token;
  }
  if (tokenData.expires_in) {
    const expiresAt = new Date();
    expiresAt.setSeconds(expiresAt.getSeconds() + tokenData.expires_in);
    account.expiresAt = expiresAt;
  }
  account.isActive = true; // Ensure account object reflects active status

  return tokenData.access_token;
}

/**
 * Refresh Reddit access token using refresh token
 * Updates the account object with the new token
 */
async function refreshRedditToken(account: SocialAccount): Promise<string> {
  if (!account.refreshToken) {
    throw new Error('No refresh token available for Reddit account. Please reconnect your account.');
  }

  const clientId = process.env.REDDIT_CLIENT_ID;
  const clientSecret = process.env.REDDIT_CLIENT_SECRET;
  const userAgent = `${process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'}/1.0 by ${clientId}`;

  if (!clientId || !clientSecret) {
    throw new Error('Reddit client configuration missing');
  }

  const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');

  const tokenResp = await fetch('https://www.reddit.com/api/v1/access_token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Authorization': `Basic ${basicAuth}`,
      'User-Agent': userAgent,
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: account.refreshToken,
    }),
  });

  if (!tokenResp.ok) {
    const errorText = await tokenResp.text();
    console.error('Reddit token refresh failed:', errorText);
    throw new Error(`Failed to refresh Reddit token: ${errorText}`);
  }

  const tokenData = await tokenResp.json() as {
    access_token: string
    refresh_token?: string
    expires_in?: number
    scope?: string
    token_type: 'bearer'
  };

  // Update account in Firestore with new tokens
  const accountRef = adminDb.collection('social_accounts').doc(account.id);
  const updateData: Record<string, unknown> = {
    accessToken: tokenData.access_token,
    lastSyncAt: admin.firestore.FieldValue.serverTimestamp(), // Update lastSyncAt to track when token was refreshed
  };

  if (tokenData.refresh_token) {
    updateData.refreshToken = tokenData.refresh_token;
  }

  // Reddit access tokens expire in 1 day (24 hours), but refresh tokens don't expire
  // Since we have auto-refresh, set expiresAt to a long time (1 year) for tracking
  // The actual access token will be refreshed automatically before it expires
  if (account.refreshToken || tokenData.refresh_token) {
    // We have a refresh token, so set long expiration (1 year) since we can always refresh
    const expiresAt = admin.firestore.Timestamp.fromDate(
      new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)
    );
    updateData.expiresAt = expiresAt;
    console.log(`Reddit access token refreshed (expires in ${tokenData.expires_in || 86400} seconds / ${((tokenData.expires_in || 86400) / 3600).toFixed(1)} hours). Refresh token valid indefinitely - expiresAt set to 1 year for tracking.`);
  } else if (tokenData.expires_in) {
    // No refresh token, use actual expiration
    const expiresAt = admin.firestore.Timestamp.fromDate(
      new Date(Date.now() + tokenData.expires_in * 1000)
    );
    updateData.expiresAt = expiresAt;
    console.log(`⚠️ Reddit token refreshed but no refresh token available. Token expires in ${tokenData.expires_in} seconds (${(tokenData.expires_in / 3600).toFixed(1)} hours).`);
  }

  await accountRef.update(updateData);
  console.log(`✓ Refreshed Reddit token for account: ${account.accountName}`);

  // Update the account object with new token for immediate use
  account.accessToken = tokenData.access_token;
  if (tokenData.refresh_token) {
    account.refreshToken = tokenData.refresh_token;
  }
  if (tokenData.expires_in) {
    const expiresAt = new Date();
    expiresAt.setSeconds(expiresAt.getSeconds() + tokenData.expires_in);
    account.expiresAt = expiresAt;
  }

  return tokenData.access_token;
}

/**
 * Refresh LinkedIn access token using refresh token
 * Updates the account object with the new token
 */
async function refreshLinkedInToken(account: SocialAccount): Promise<string> {
  if (!account.refreshToken) {
    throw new Error('No refresh token available for LinkedIn account. Please reconnect your account.');
  }

  const clientId = process.env.LINKEDIN_CLIENT_ID;
  const clientSecret = process.env.LINKEDIN_CLIENT_SECRET;
  const redirectUri = `${process.env.NEXT_PUBLIC_APP_URL}/api/socials/linkedin/callback`;

  if (!clientId || !clientSecret) {
    throw new Error('LinkedIn client configuration missing');
  }

  const tokenResp = await fetch('https://www.linkedin.com/oauth/v2/accessToken', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: account.refreshToken,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
    }),
  });

  if (!tokenResp.ok) {
    const errorText = await tokenResp.text();
    console.error('LinkedIn token refresh failed:', errorText);
    throw new Error(`Failed to refresh LinkedIn token: ${errorText}`);
  }

  const tokenData = await tokenResp.json() as {
    access_token: string
    refresh_token?: string
    expires_in?: number
    scope?: string
    token_type: 'bearer'
  };

  // Update account in Firestore with new tokens
  const accountRef = adminDb.collection('social_accounts').doc(account.id);
  const updateData: Partial<SocialAccount> = {
    accessToken: tokenData.access_token,
    isActive: true,
  };

  if (tokenData.refresh_token) {
    updateData.refreshToken = tokenData.refresh_token;
  }

  if (tokenData.expires_in) {
    const expiresAt = new Date();
    expiresAt.setSeconds(expiresAt.getSeconds() + tokenData.expires_in);
    updateData.expiresAt = expiresAt;
  }

  await accountRef.update(updateData);
  console.log(`✓ Refreshed LinkedIn token for account: ${account.accountName}`);

  // Update the account object with new token for immediate use
  account.accessToken = tokenData.access_token;
  if (tokenData.refresh_token) {
    account.refreshToken = tokenData.refresh_token;
  }
  if (tokenData.expires_in) {
    const expiresAt = new Date();
    expiresAt.setSeconds(expiresAt.getSeconds() + tokenData.expires_in);
    account.expiresAt = expiresAt;
  }
  account.isActive = true;

  return tokenData.access_token;
}

/**
 * Refresh YouTube access token using refresh token
 * Updates the account object with the new token
 */
async function refreshYouTubeToken(account: SocialAccount): Promise<string> {
  if (!account.refreshToken) {
    throw new Error('No refresh token available for YouTube account. Please reconnect your account.');
  }

  const clientId = process.env.YOUTUBE_CLIENT_ID;
  const clientSecret = process.env.YOUTUBE_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    throw new Error('YouTube client configuration missing');
  }

  const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'refresh_token',
      refresh_token: account.refreshToken,
    }),
  });

  if (!tokenResp.ok) {
    const errorText = await tokenResp.text();
    console.error('YouTube token refresh failed:', errorText);
    throw new Error(`Failed to refresh YouTube token: ${errorText}`);
  }

  const tokenData = await tokenResp.json() as {
    access_token: string
    refresh_token?: string
    expires_in?: number
    scope?: string
    token_type: 'bearer'
  };

  // Update account in Firestore with new tokens
  const accountRef = adminDb.collection('social_accounts').doc(account.id);
  const updateData: Record<string, unknown> = {
    accessToken: tokenData.access_token,
    isActive: true,
    lastSyncAt: admin.firestore.FieldValue.serverTimestamp(), // Update lastSyncAt to track when token was refreshed
  };

  // YouTube may not return a new refresh token, keep existing one if not provided
  if (tokenData.refresh_token) {
    updateData.refreshToken = tokenData.refresh_token;
  }

  // YouTube access tokens expire in 1 hour, but refresh tokens don't expire
  // Since we have auto-refresh, set expiresAt to a long time (1 year) for tracking
  // The actual access token will be refreshed automatically before it expires
  if (account.refreshToken || tokenData.refresh_token) {
    // We have a refresh token, so set long expiration (1 year) since we can always refresh
    const expiresAt = admin.firestore.Timestamp.fromDate(
      new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)
    );
    updateData.expiresAt = expiresAt;
    console.log(`YouTube access token refreshed (expires in ${tokenData.expires_in || 3600} seconds / ${((tokenData.expires_in || 3600) / 3600).toFixed(1)} hours). Refresh token valid indefinitely - expiresAt set to 1 year for tracking.`);
  } else if (tokenData.expires_in) {
    // No refresh token, use actual expiration
    const expiresAt = admin.firestore.Timestamp.fromDate(
      new Date(Date.now() + tokenData.expires_in * 1000)
    );
    updateData.expiresAt = expiresAt;
    console.log(`⚠️ YouTube token refreshed but no refresh token available. Token expires in ${tokenData.expires_in} seconds (${(tokenData.expires_in / 3600).toFixed(1)} hours).`);
  }

  await accountRef.update(updateData);
  console.log(`✓ Refreshed YouTube token for account: ${account.accountName}`);

  // Update the account object with new token for immediate use
  account.accessToken = tokenData.access_token;
  if (tokenData.refresh_token) {
    account.refreshToken = tokenData.refresh_token;
  }
  if (tokenData.expires_in) {
    const expiresAt = new Date();
    expiresAt.setSeconds(expiresAt.getSeconds() + tokenData.expires_in);
    account.expiresAt = expiresAt;
  }
  account.isActive = true;

  return tokenData.access_token;
}

/**
 * Get Pinterest API base URL
 * Uses sandbox API for trial apps or when explicitly configured
 */
export function getPinterestApiBaseUrl(): string {
  // Check if sandbox is explicitly enabled via environment variable
  const useSandbox = process.env.PINTEREST_USE_SANDBOX === 'true' || 
                     process.env.NEXT_PUBLIC_ENV === 'dev';
  
  return useSandbox 
    ? 'https://api-sandbox.pinterest.com'
    : 'https://api.pinterest.com';
}

/**
 * Refresh Pinterest access token using refresh token
 * Updates the account object with the new token
 */
async function refreshPinterestToken(account: SocialAccount): Promise<string> {
  if (!account.refreshToken) {
    throw new Error('No refresh token available for Pinterest account. Please reconnect your account.');
  }

  const clientId = process.env.PINTEREST_CLIENT_ID;
  const clientSecret = process.env.PINTEREST_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    throw new Error('Pinterest client configuration missing');
  }

  const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const apiBaseUrl = getPinterestApiBaseUrl();

  const tokenResp = await fetch(`${apiBaseUrl}/v5/oauth/token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Authorization': `Basic ${basicAuth}`,
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: account.refreshToken,
    }),
  });

  if (!tokenResp.ok) {
    const errorText = await tokenResp.text();
    console.error('Pinterest token refresh failed:', errorText);
    
    // Check if this is a token mismatch error (production token with sandbox API or vice versa)
    const errorData = JSON.parse(errorText || '{}');
    if (errorData.code === 283 || errorText.includes('authorization grant is invalid')) {
      const isSandbox = apiBaseUrl.includes('sandbox');
      const errorMsg = isSandbox
        ? 'Pinterest refresh token was obtained from production OAuth but is being used with sandbox API. Please reconnect your Pinterest account to get sandbox-compatible tokens.'
        : 'Pinterest refresh token is invalid or expired. Please reconnect your Pinterest account.';
      
      // Mark account as needing reconnection
      try {
        const accountRef = adminDb.collection('social_accounts').doc(account.id);
        await accountRef.update({
          isActive: false,
          accessToken: admin.firestore.FieldValue.delete(),
          refreshToken: admin.firestore.FieldValue.delete(),
          expiresAt: admin.firestore.FieldValue.delete(),
        });
        console.log(`Marked Pinterest account ${account.id} as inactive due to token mismatch`);
      } catch (updateError) {
        console.error('Failed to update account status:', updateError);
      }
      
      throw new Error(errorMsg);
    }
    
    throw new Error(`Failed to refresh Pinterest token: ${errorText}`);
  }

  const tokenData = await tokenResp.json() as {
    access_token: string
    refresh_token?: string
    expires_in?: number
    scope?: string
    token_type: 'bearer'
  };

  // Update account in Firestore with new tokens
  const accountRef = adminDb.collection('social_accounts').doc(account.id);
  const updateData: Record<string, unknown> = {
    accessToken: tokenData.access_token,
    isActive: true,
  };

  if (tokenData.refresh_token) {
    updateData.refreshToken = tokenData.refresh_token;
  }

  if (tokenData.expires_in) {
    // Convert expires_in (seconds) to Firestore Timestamp
    const expiresAt = admin.firestore.Timestamp.fromDate(
      new Date(Date.now() + tokenData.expires_in * 1000)
    );
    updateData.expiresAt = expiresAt;
    console.log(`Pinterest token expires in ${tokenData.expires_in} seconds (${(tokenData.expires_in / 86400).toFixed(1)} days)`);
  }

  await accountRef.update(updateData);
  console.log(`✓ Refreshed Pinterest token for account: ${account.accountName}`);

  // Update the account object with new token for immediate use
  account.accessToken = tokenData.access_token;
  if (tokenData.refresh_token) {
    account.refreshToken = tokenData.refresh_token;
  }
  if (tokenData.expires_in) {
    // Convert expires_in (seconds) to Date for the account object
    const expiresAt = new Date(Date.now() + tokenData.expires_in * 1000);
    account.expiresAt = expiresAt;
  }
  account.isActive = true;

  return tokenData.access_token;
}

/**
 * Refresh TikTok access token using refresh token
 * Updates the account object with the new token
 */
async function refreshTikTokToken(account: SocialAccount): Promise<string> {
  if (!account.refreshToken) {
    throw new Error('No refresh token available for TikTok account. Please reconnect your account.');
  }

  const clientId = process.env.TIKTOK_CLIENT_ID;
  const clientSecret = process.env.TIKTOK_CLIENT_SECRET;
  const redirectUri = `${process.env.NEXT_PUBLIC_APP_URL}/api/socials/tiktok/callback`;

  if (!clientId || !clientSecret) {
    throw new Error('TikTok client configuration missing');
  }

  const tokenResp = await fetch('https://open.tiktokapis.com/v2/oauth/token/', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      client_key: clientId,
      client_secret: clientSecret,
      grant_type: 'refresh_token',
      refresh_token: account.refreshToken,
      redirect_uri: redirectUri,
    }),
  });

  if (!tokenResp.ok) {
    const errorText = await tokenResp.text();
    console.error('TikTok token refresh failed:', errorText);
    throw new Error(`Failed to refresh TikTok token: ${errorText}`);
  }

  const tokenData = await tokenResp.json();
  const access_token = tokenData.data?.access_token || tokenData.access_token;
  const refresh_token = tokenData.data?.refresh_token || tokenData.refresh_token;
  const expires_in = tokenData.data?.expires_in || tokenData.expires_in;

  if (!access_token) {
    throw new Error('TikTok token refresh response missing access_token');
  }

  // Update account in Firestore with new tokens
  const accountRef = adminDb.collection('social_accounts').doc(account.id);
  const updateData: Partial<SocialAccount> = {
    accessToken: access_token,
    isActive: true,
  };

  if (refresh_token) {
    updateData.refreshToken = refresh_token;
  }

  if (expires_in) {
    const expiresAt = new Date();
    expiresAt.setSeconds(expiresAt.getSeconds() + expires_in);
    updateData.expiresAt = expiresAt;
  }

  await accountRef.update(updateData);
  console.log(`✓ Refreshed TikTok token for account: ${account.accountName}`);

  // Update the account object with new token for immediate use
  account.accessToken = access_token;
  if (refresh_token) {
    account.refreshToken = refresh_token;
  }
  if (expires_in) {
    const expiresAt = new Date();
    expiresAt.setSeconds(expiresAt.getSeconds() + expires_in);
    account.expiresAt = expiresAt;
  }
  account.isActive = true;

  return access_token;
}

/**
 * Helper function to check if a token is expired or about to expire
 * Returns true if token needs refresh (within buffer time)
 * For TikTok, uses a longer buffer (1 hour) since tokens expire in 24 hours
 */
function isTokenExpired(account: SocialAccount, bufferMinutes: number = 5): boolean {
  if (!account.expiresAt) {
    // No expiration date - if we have refresh token, assume we can refresh
    return !!account.refreshToken;
  }
  
  // Handle both Date and Firestore Timestamp types
  let expiresAt: Date;
  if (account.expiresAt instanceof Date) {
    expiresAt = account.expiresAt;
  } else if (account.expiresAt && typeof account.expiresAt === 'object' && 'toDate' in account.expiresAt) {
    // Firestore Timestamp
    expiresAt = (account.expiresAt as { toDate: () => Date }).toDate();
  } else {
    // Unknown type, assume expired if we have refresh token
    return !!account.refreshToken;
  }
  
  // For TikTok, use 1 hour buffer since access tokens expire in 24 hours
  // This ensures we refresh proactively before expiration
  const effectiveBuffer = account.platform === 'tiktok' ? 60 : bufferMinutes;
  
  // Refresh if token expires within buffer time
  const bufferTime = new Date(Date.now() + effectiveBuffer * 60 * 1000);
  return expiresAt <= bufferTime;
}

/**
 * Proactively refresh token if expired or about to expire
 * Returns the access token (refreshed or original)
 * For TikTok, refreshes proactively 1 hour before expiration (tokens expire in 24 hours)
 */
async function ensureValidToken(account: SocialAccount, platform: string): Promise<string> {
  if (!account.accessToken) {
    throw new Error(`No access token found for ${platform} account: ${account.accountName}`);
  }

  // Check if token needs refresh (uses platform-specific buffer time)
  if (!isTokenExpired(account, 5)) {
    return account.accessToken;
  }

  // Token is expired or about to expire, try to refresh
  if (!account.refreshToken) {
    throw new Error(`No refresh token available for ${platform} account. Please reconnect your account.`);
  }

  console.log(`Refreshing ${platform} token for account ${account.accountName}...`);

  try {
    switch (platform.toLowerCase()) {
      case 'linkedin':
        return await refreshLinkedInToken(account);
      case 'youtube':
        return await refreshYouTubeToken(account);
      case 'pinterest':
        return await refreshPinterestToken(account);
      case 'tiktok':
        return await refreshTikTokToken(account);
      case 'x':
      case 'twitter':
        return await refreshXToken(account);
      case 'reddit':
        return await refreshRedditToken(account);
      case 'instagram':
        return await refreshInstagramToken(account);
      default:
        console.warn(`No refresh function available for platform: ${platform}`);
        return account.accessToken;
    }
  } catch (error) {
    console.error(`Failed to refresh ${platform} token:`, error);
    // Return original token - let the API call fail and handle error there
    return account.accessToken;
  }
}

/**
 * Publish to LinkedIn
 */
export async function publishToLinkedIn(account: SocialAccount, post: ScheduledPost): Promise<{ postId?: string; publishedUrl?: string } | undefined> {
  // Proactively refresh token if expired or about to expire
  try {
    await ensureValidToken(account, 'linkedin');
  } catch (error) {
    console.warn('LinkedIn token refresh failed, will attempt publish with current token:', error);
  }
  // LinkedIn accountId might already be a URN (from OpenID Connect) or just an ID
  // Handle both cases: if it's already a URN, use it directly; otherwise construct it
  let author: string;
  if (account.accountId.startsWith('urn:li:')) {
    // Already a URN, use it directly
    author = account.accountId;
  } else {
    // Extract numeric ID or use as-is, then construct URN
    author = account.accountType === 'organization' 
      ? `urn:li:organization:${account.accountId}`
      : `urn:li:person:${account.accountId}`;
  }

  // Process media if available
  const imageAssets: string[] = [];
  const documentAssets: string[] = [];
  const videoAssets: string[] = [];
  if (post.content?.mediaUrls && post.content.mediaUrls.length > 0) {
    console.log('Processing media for LinkedIn:', post.content.mediaUrls.length, 'files');
    
    for (const mediaUrl of post.content.mediaUrls) {
      try {
        // Extract the path from the Firebase Storage URL
        const pathMatch = mediaUrl.match(/\/o\/(.+?)\?/);
        if (!pathMatch || !pathMatch[1]) {
          console.warn(`Invalid Firebase Storage URL format: ${mediaUrl}`);
          continue;
        }

        const path = decodeURIComponent(pathMatch[1]);
        
        // Check if this is a PDF file
        const isPdf = /\.pdf$/i.test(path);
        // Check if this is an image file
        const isImage = /\.(jpg|jpeg|png|gif|webp|bmp)$/i.test(path);
        // Check if this is a video file
        const isVideo = /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i.test(path);
        
        if (!isImage && !isPdf && !isVideo) {
          console.log(`Skipping unsupported file type for LinkedIn: ${path}`);
          continue;
        }

        // Download file from Firebase Storage
        const bucket = admin.storage().bucket();
        const file = bucket.file(path);
        
        const [exists] = await file.exists();
        if (!exists) {
          console.warn(`File not found in storage: ${path}`);
          continue;
        }

        // Download file as buffer
        const [fileBuffer] = await file.download();
        const [metadata] = await file.getMetadata();
        const contentType = metadata.contentType || (
          isPdf ? 'application/pdf' : 
          isVideo ? 'video/mp4' : 
          'image/jpeg'
        );

        // Determine recipe and asset array based on file type
        const recipe = isPdf 
          ? 'urn:li:digitalmediaRecipe:feedshare-document'
          : isVideo
          ? 'urn:li:digitalmediaRecipe:feedshare-video'
          : 'urn:li:digitalmediaRecipe:feedshare-image';
        const targetAssets = isPdf ? documentAssets : isVideo ? videoAssets : imageAssets;

        // Step 1: Register upload with LinkedIn Assets API
        const registerResponse = await fetch('https://api.linkedin.com/v2/assets?action=registerUpload', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${account.accessToken}`,
            'Content-Type': 'application/json',
            'X-Restli-Protocol-Version': '2.0.0',
            'LinkedIn-Version': '202401'
          },
          body: JSON.stringify({
            registerUploadRequest: {
              recipes: [recipe],
              owner: author,
              serviceRelationships: [{
                relationshipType: 'OWNER',
                identifier: 'urn:li:userGeneratedContent'
              }]
            }
          })
        });

        if (!registerResponse.ok) {
          const errorText = await registerResponse.text();
          const fileType = isPdf ? 'PDF' : isVideo ? 'video' : 'image';
          
          // Check for expired token error
          if (registerResponse.status === 401 || registerResponse.status === 403) {
            const errorTextLower = errorText.toLowerCase();
            if (errorTextLower.includes('token') && (errorTextLower.includes('expired') || errorTextLower.includes('invalid'))) {
              // Mark account as needing reconnection
              const accountRef = adminDb.collection('social_accounts').doc(account.id);
              await accountRef.update({
                isActive: false,
                accessToken: admin.firestore.FieldValue.delete(),
                expiresAt: admin.firestore.FieldValue.delete(),
              });
              
              throw new Error('LinkedIn access token has expired. Please reconnect your LinkedIn account in Settings > Social Connections.');
            }
          }
          
          console.error(`LinkedIn asset registration error for ${fileType}:`, errorText);
          continue;
        }

        const registerData = await registerResponse.json();
        const uploadUrl = registerData.value?.uploadMechanism?.['com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest']?.uploadUrl;
        const assetId = registerData.value?.asset;

        if (!uploadUrl || !assetId) {
          console.error('LinkedIn asset registration missing upload URL or asset ID');
          continue;
        }

        // Step 2: Upload file to LinkedIn
        // Convert Buffer to ArrayBuffer for fetch
        const arrayBuffer = fileBuffer.buffer.slice(
          fileBuffer.byteOffset,
          fileBuffer.byteOffset + fileBuffer.byteLength
        ) as ArrayBuffer;
        
        const uploadResponse = await fetch(uploadUrl, {
          method: 'PUT',
          headers: {
            'Content-Type': contentType
          },
          body: arrayBuffer
        });

        if (!uploadResponse.ok) {
          const errorText = await uploadResponse.text();
          const fileType = isPdf ? 'PDF' : isVideo ? 'video' : 'image';
          console.error(`LinkedIn ${fileType} upload error:`, errorText);
          continue;
        }

        // Step 3: Store asset URN
        targetAssets.push(assetId);
        const fileType = isPdf ? 'PDF' : isVideo ? 'video' : 'image';
        console.log(`✓ LinkedIn ${fileType} uploaded successfully:`, assetId);
      } catch (error) {
        console.error(`Error processing media file ${mediaUrl} for LinkedIn:`, error);
        continue;
      }
    }
  }
  
  interface LinkedInShareContent {
    shareCommentary: {
      text: string;
    };
    shareMediaCategory: 'IMAGE' | 'DOCUMENT' | 'VIDEO' | 'NONE';
    media?: Array<{
      status: 'READY';
      media: string;
      title: {
        text: string;
      };
    }>;
  }
  
  const shareContent: LinkedInShareContent = {
    shareCommentary: {
      text: post.content.text
    },
    shareMediaCategory: 'NONE'
  };

  // Add media if available
  // LinkedIn prioritizes: videos > documents > images
  if (videoAssets.length > 0) {
    shareContent.shareMediaCategory = 'VIDEO';
    shareContent.media = videoAssets.map(asset => ({
      status: 'READY',
      media: asset,
      title: {
        text: post.content.text?.substring(0, 50) || 'Post video'
      }
    }));
  } else if (documentAssets.length > 0) {
    shareContent.shareMediaCategory = 'DOCUMENT';
    shareContent.media = documentAssets.map(asset => ({
      status: 'READY',
      media: asset,
      title: {
        text: post.content.text?.substring(0, 50) || 'Post document'
      }
    }));
  } else if (imageAssets.length > 0) {
    shareContent.shareMediaCategory = 'IMAGE';
    shareContent.media = imageAssets.map(asset => ({
      status: 'READY',
      media: asset,
      title: {
        text: post.content.text?.substring(0, 50) || 'Post image'
      }
    }));
  } else {
    shareContent.shareMediaCategory = 'NONE';
  }

  const shareData = {
    author,
    lifecycleState: 'PUBLISHED',
    specificContent: {
      'com.linkedin.ugc.ShareContent': shareContent
    },
    visibility: {
      'com.linkedin.ugc.MemberNetworkVisibility': 'PUBLIC'
    }
  };

  console.log('Publishing to LinkedIn:', {
    accountId: account.accountId,
    accountType: account.accountType,
    author: author,
    contentLength: post.content.text?.length || 0
  });

  const response = await fetch('https://api.linkedin.com/v2/ugcPosts', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${account.accessToken}`,
      'Content-Type': 'application/json',
      'X-Restli-Protocol-Version': '2.0.0',
      'LinkedIn-Version': '202401'
    },
    body: JSON.stringify(shareData)
  });

  if (!response.ok) {
    const errorText = await response.text();
    let errorMessage = `LinkedIn API error (${response.status}): ${errorText}`;
    let isDuplicate = false;
    
    // Try to parse error if it's JSON
    try {
      const errorJson = JSON.parse(errorText);
      if (errorJson.message) {
        errorMessage = `LinkedIn API error (${response.status}): ${errorJson.message}`;
        
        // Check for duplicate post error
        if (errorJson.message.includes('duplicate') || 
            errorJson.message.includes('Duplicate') ||
            errorJson.errorDetails?.inputErrors?.some((e: { code?: string }) => e.code === 'DUPLICATE_POST')) {
          isDuplicate = true;
          errorMessage = 'Content is a duplicate of an existing LinkedIn post';
        }
      }
      if (errorJson.serviceErrorCode) {
        errorMessage += ` | Code: ${errorJson.serviceErrorCode}`;
      }
    } catch {
      // Not JSON, use text as-is
      // Also check plain text for duplicate
      if (errorText.includes('duplicate') || errorText.includes('Duplicate')) {
        isDuplicate = true;
        errorMessage = 'Content is a duplicate of an existing LinkedIn post';
      }
    }
    
    // Handle duplicate posts gracefully - treat as success since content was already posted
    if (isDuplicate && response.status === 422) {
      console.log('LinkedIn duplicate post detected (content already posted):', {
        accountName: account.accountName,
        accountId: account.accountId,
        message: errorMessage
      });
      // Return success for duplicates - the content is already on LinkedIn
      console.log(`Published to LinkedIn account: ${account.accountName} (duplicate - already posted)`);
      return;
    }
    
    console.error('LinkedIn publish failed:', {
      status: response.status,
      statusText: response.statusText,
      error: errorText,
      author: author,
      accountId: account.accountId,
      accountType: account.accountType
    });
    
    // Check for expired token error - try refresh first
    if (response.status === 401 || response.status === 403) {
      const errorTextLower = errorText.toLowerCase();
      if (errorTextLower.includes('token') && (errorTextLower.includes('expired') || errorTextLower.includes('invalid'))) {
        // Try to refresh token before marking as needing reconnection
        if (account.refreshToken) {
          try {
            console.log('LinkedIn token expired, attempting refresh...');
            await refreshLinkedInToken(account);
            // Retry the request with new token
            const retryResponse = await fetch('https://api.linkedin.com/v2/ugcPosts', {
              method: 'POST',
              headers: {
                'Authorization': `Bearer ${account.accessToken}`,
                'Content-Type': 'application/json',
                'X-Restli-Protocol-Version': '2.0.0',
                'LinkedIn-Version': '202401'
              },
              body: JSON.stringify(shareData)
            });
            if (retryResponse.ok) {
              const retryData = await retryResponse.json();
              const retryPostId = retryData.id;
              const retryPublishedUrl = retryPostId ? constructPlatformUrl('linkedin', retryPostId, account) : undefined;
              console.log(`Published to LinkedIn account: ${account.accountName} (after token refresh)`, {
                postId: retryPostId || 'unknown'
              });
              return retryPostId ? { postId: retryPostId, publishedUrl: retryPublishedUrl } : undefined;
            }
          } catch (refreshError) {
            console.error('LinkedIn token refresh failed:', refreshError);
          }
        }
        // If refresh failed or no refresh token, mark as needing reconnection
        const accountRef = adminDb.collection('social_accounts').doc(account.id);
        await accountRef.update({
          isActive: false,
          accessToken: admin.firestore.FieldValue.delete(),
          expiresAt: admin.firestore.FieldValue.delete(),
        });
        
        throw new Error('LinkedIn access token has expired. Please reconnect your LinkedIn account in Settings > Social Connections.');
      }
    }
    
    throw new Error(errorMessage);
  }

  const responseData = await response.json();
  const postId = responseData.id;
  const publishedUrl = postId ? constructPlatformUrl('linkedin', postId, account) : undefined;
  
  console.log(`Published to LinkedIn account: ${account.accountName}`, {
    postId: postId || 'unknown'
  });
  
  return postId ? { postId, publishedUrl } : undefined;
}

/**
 * Check if Threads access token is expired or about to expire (within 7 days)
 * Returns true if token needs reconnection
 */
function isThreadsTokenExpired(account: SocialAccount): boolean {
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

/**
 * Check if Instagram access token is expired or about to expire (within 7 days)
 * Instagram tokens can be refreshed if they're at least 24 hours old but not expired
 * Returns true if token needs refresh
 */
function isInstagramTokenExpired(account: SocialAccount): boolean {
  if (!account.expiresAt) {
    // No expiration date - assume valid but log warning
    console.warn(`Instagram account ${account.accountName} has no expiration date set`);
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
  
  // Refresh if token expires within 7 days (to ensure we refresh before it expires)
  // Instagram requires token to be at least 24 hours old to refresh
  const sevenDaysFromNow = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const isExpired = expiresAt <= sevenDaysFromNow;
  
  if (isExpired) {
    const daysUntilExpiry = Math.ceil((expiresAt.getTime() - Date.now()) / (24 * 60 * 60 * 1000));
    console.warn(`Instagram token for ${account.accountName} is expired or expiring soon (${daysUntilExpiry} days)`);
  }
  
  return isExpired;
}

/**
 * Refresh Instagram long-lived access token
 * Instagram tokens can be refreshed if they're at least 24 hours old but not expired
 * Refreshing gives another 60 days
 * Reference: https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/business-login#step-4---refresh-a-long-lived-token
 */
async function refreshInstagramToken(account: SocialAccount): Promise<string> {
  if (!account.accessToken) {
    throw new Error('No access token available for Instagram account. Please reconnect your account.');
  }

  const clientSecret = process.env.INSTAGRAM_CLIENT_SECRET || process.env.FACEBOOK_CLIENT_SECRET;
  if (!clientSecret) {
    throw new Error('Instagram client secret not configured');
  }

  // Refresh the long-lived token
  // Endpoint: GET /access_token?grant_type=ig_refresh_token&access_token={long-lived-token}
  const refreshResponse = await fetch(
    `https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${account.accessToken}`,
    {
      method: 'GET',
    }
  );

  if (!refreshResponse.ok) {
    const errorText = await refreshResponse.text();
    console.error('Instagram token refresh failed:', errorText);
    
    // If refresh fails, token might be expired (can't refresh expired tokens)
    if (refreshResponse.status === 400 || refreshResponse.status === 401) {
      const errorTextLower = errorText.toLowerCase();
      if (errorTextLower.includes('token') && (errorTextLower.includes('expired') || errorTextLower.includes('invalid'))) {
        // Mark account as needing reconnection
        const accountRef = adminDb.collection('social_accounts').doc(account.id);
        await accountRef.update({
          isActive: false,
          accessToken: admin.firestore.FieldValue.delete(),
          expiresAt: admin.firestore.FieldValue.delete(),
        });
        
        throw new Error('Instagram access token has expired and cannot be refreshed. Please reconnect your Instagram account in Settings > Social Connections.');
      }
    }
    
    throw new Error(`Failed to refresh Instagram token: ${errorText}`);
  }

  const tokenData = await refreshResponse.json() as {
    access_token: string;
    token_type: string;
    expires_in: number;
  };

  if (!tokenData.access_token) {
    throw new Error('Instagram token refresh response missing access_token');
  }

  // Calculate new expiration time (60 days from now)
  const expiresAt = new Date(Date.now() + (tokenData.expires_in || 5184000) * 1000);

  // Update account in Firestore with new token
  const accountRef = adminDb.collection('social_accounts').doc(account.id);
  await accountRef.update({
    accessToken: tokenData.access_token,
    expiresAt,
    isActive: true,
    lastSyncAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  console.log(`✓ Refreshed Instagram token for account: ${account.accountName} (expires in ${tokenData.expires_in || 5184000} seconds / ${((tokenData.expires_in || 5184000) / 86400).toFixed(1)} days)`);

  // Update the account object with new token for immediate use
  account.accessToken = tokenData.access_token;
  account.expiresAt = expiresAt;
  account.isActive = true;

  return tokenData.access_token;
}

/**
 * Check if X access token needs refresh
 * X access tokens expire in 2 hours, but refresh tokens don't expire
 * Since we set expiresAt to 1 year (for tracking), we check lastSyncAt instead
 * Refresh proactively if token is older than 1.5 hours (90 minutes)
 */
function isXTokenExpired(account: SocialAccount): boolean {
  // If no refresh token, can't refresh - return false to let API call fail naturally
  if (!account.refreshToken) {
    return false;
  }

  // Check lastSyncAt to determine if access token needs refresh
  // X access tokens expire in 2 hours, so refresh if older than 1.5 hours (90 minutes)
  if (account.lastSyncAt) {
    let lastSync: Date;
    if (account.lastSyncAt instanceof Date) {
      lastSync = account.lastSyncAt;
    } else if (account.lastSyncAt && typeof account.lastSyncAt === 'object' && 'toDate' in account.lastSyncAt) {
    // Firestore Timestamp
      lastSync = (account.lastSyncAt as { toDate: () => Date }).toDate();
  } else {
      // Unknown type, assume needs refresh if we have refresh token
    return true;
  }
  
    // Refresh if token is older than 90 minutes (1.5 hours)
    // X access tokens expire in 2 hours, so this gives us a 30-minute buffer
    const ninetyMinutesAgo = new Date(Date.now() - 90 * 60 * 1000);
    return lastSync <= ninetyMinutesAgo;
  }
  
  // No lastSyncAt means we don't know when token was issued, refresh to be safe
  return true;
}

/**
 * Publish to X via API v2 using user-context OAuth 2.0 token
 */
export async function publishToX(account: SocialAccount, post: ScheduledPost): Promise<{ postId?: string; publishedUrl?: string } | undefined> {
  // Proactively refresh token if expired or about to expire
  if (isXTokenExpired(account) && account.refreshToken) {
    console.log(`X access token expired or expiring soon for account ${account.accountName}, refreshing...`);
    try {
      await refreshXToken(account);
      console.log(`✓ Proactively refreshed X token for account ${account.accountName}`);
    } catch (refreshError) {
      // If proactive refresh fails, we'll still try to publish and let the 401 handler deal with it
      // This prevents issues if the refresh fails but the token is still valid
      console.warn(`Proactive X token refresh failed, will attempt publish with current token:`, refreshError);
    }
  }
  console.log('Publishing to X:', {
    accountName: account.accountName,
    accountId: account.accountId,
    hasAccessToken: !!account.accessToken,
    contentLength: post.content?.text?.length || 0,
    mediaCount: post.content?.mediaUrls?.length || 0
  });

  if (!account.accessToken) {
    console.error('No access token for X account:', account.accountName);
    throw new Error(`No X access token found for account: ${account.accountName}`);
  }

  const tweetText = post.content?.text?.trim();
  if (!tweetText) {
    throw new Error('Tweet text is required');
  }

  console.log('Posting tweet:', { text: tweetText.substring(0, 50) + '...' });

  // Upload media if any
  const mediaIds: string[] = [];
  const mediaErrors: string[] = [];
  
  if (post.content?.mediaUrls && post.content.mediaUrls.length > 0) {
    console.log('🖼️  Uploading media to X:', post.content.mediaUrls.length, 'files');
    console.log('Media URLs:', post.content.mediaUrls);
    
    for (const mediaUrl of post.content.mediaUrls) {
      try {
        // Extract the path from the Firebase Storage URL
        const pathMatch = mediaUrl.match(/\/o\/(.+?)\?/);
        if (!pathMatch || !pathMatch[1]) {
          const error = `Invalid Firebase Storage URL format: ${mediaUrl}`;
          console.error('❌', error);
          mediaErrors.push(error);
          continue;
        }
        
        const path = decodeURIComponent(pathMatch[1]);
        console.log('📥 Downloading media from Firebase Storage:', path);
        
        // Download media from Firebase Storage using Admin SDK
        const bucket = admin.storage().bucket();
        const file = bucket.file(path);
        
        // Check if file exists
        const [exists] = await file.exists();
        if (!exists) {
          const error = `File not found in storage: ${path}`;
          console.error('❌', error);
          mediaErrors.push(error);
          continue;
        }
        
        // Download file as buffer
        const [fileBuffer] = await file.download();
        
        // Get file metadata to determine content type
        const [metadata] = await file.getMetadata();
        const contentType = metadata.contentType || 'image/jpeg';
        
        // Check if this is a video file
        const isVideo = /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i.test(path);
        
        console.log('✓ Downloaded media:', {
          path,
          size: fileBuffer.length,
          contentType,
          isVideo
        });
        
        // Upload to X Media API v2 (designed for OAuth 2.0)
        // Docs: https://docs.x.com/x-api/media/upload-media
        // Convert Buffer to ArrayBuffer for Blob
        const arrayBuffer = fileBuffer.buffer.slice(
          fileBuffer.byteOffset,
          fileBuffer.byteOffset + fileBuffer.byteLength
        ) as ArrayBuffer;
        
        // Use appropriate media category based on file type
        // Per X API v2 docs: https://docs.x.com/x-api/media/upload-media
        // tweet_video for videos, tweet_image for images/GIFs
        const mediaCategory = isVideo ? 'tweet_video' : 'tweet_image';
        
        const formData = new FormData();
        formData.append('media', new Blob([arrayBuffer], { type: contentType }));
        formData.append('media_category', mediaCategory);
        if (contentType) {
          formData.append('media_type', contentType);
        }
        
        console.log('📤 Uploading to X Media API v2...', {
          mediaCategory,
          contentType,
          size: fileBuffer.length
        });
        
        // Helper function to upload media with token refresh on 401
        const uploadMedia = async (accessToken: string, formDataToUse: FormData): Promise<Response> => {
          const uploadResponse = await fetch('https://api.x.com/2/media/upload', {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${accessToken}`,
            },
            body: formDataToUse
          });

          console.log('X Media API response status:', uploadResponse.status, uploadResponse.statusText);

          if (!uploadResponse.ok) {
            const errorText = await uploadResponse.text();
            console.error('❌ X Media upload error:', {
              status: uploadResponse.status,
              statusText: uploadResponse.statusText,
              error: errorText
            });
            
            // Try token refresh on 401 errors
            if (uploadResponse.status === 401 && account.refreshToken) {
              console.log('X token expired during media upload, attempting refresh...');
              const newToken = await refreshXToken(account);
              // Retry with new token (need to recreate formData as it's been consumed)
              const retryFormData = new FormData();
              retryFormData.append('media', new Blob([arrayBuffer], { type: contentType }));
              retryFormData.append('media_category', mediaCategory);
              if (contentType) {
                retryFormData.append('media_type', contentType);
              }
              return await uploadMedia(newToken, retryFormData);
            }
            
            mediaErrors.push(`Failed to upload media to X (${uploadResponse.status}): ${errorText}`);
            
            // If it's an auth error, don't continue trying to upload more media
            if (uploadResponse.status === 401 || uploadResponse.status === 403) {
              console.error('⚠️  Authentication error - X OAuth token may be missing media upload scope');
              throw new Error(`X Media upload auth error: ${errorText}`);
            }
            throw new Error(`X Media upload error: ${errorText}`);
          }

          return uploadResponse;
        };

        let uploadResponse: Response;
        try {
          uploadResponse = await uploadMedia(account.accessToken, formData);
        } catch (error) {
          // If it's an auth error that couldn't be refreshed, break the loop
          if (error instanceof Error && error.message.includes('auth error')) {
            break;
          }
          // Otherwise continue with other media files
          continue;
        }

        const mediaData = await uploadResponse.json();
        console.log('X Media API response data:', mediaData);
        
        // v2 API returns data.id instead of media_id_string
        const mediaId = mediaData.data?.id || mediaData.media_id_string;
        if (mediaId) {
          mediaIds.push(mediaId);
          console.log('✅ Media uploaded to X successfully:', mediaId);
        } else {
          console.error('❌ No media ID in response:', mediaData);
          mediaErrors.push('No media ID returned from X API');
        }
      } catch (error) {
        const errorMsg = error instanceof Error ? error.message : String(error);
        console.error('❌ Error uploading media to X:', errorMsg, error);
        mediaErrors.push(errorMsg);
        // Continue with other media files or post without this media
      }
    }
    
    // Log summary
    if (mediaErrors.length > 0) {
      console.warn(`⚠️  Media upload issues: ${mediaErrors.length} error(s)`, mediaErrors);
    }
    console.log(`📊 Media upload summary: ${mediaIds.length} of ${post.content.mediaUrls.length} files uploaded successfully`);
  }

  // Create tweet with optional media
  const tweetPayload: { text: string; media?: { media_ids: string[] } } = {
    text: tweetText
  };

  if (mediaIds.length > 0) {
    tweetPayload.media = { media_ids: mediaIds };
    console.log('Including media in tweet:', mediaIds);
  }

  // Helper function to make API request with token refresh on 401
  const makeXRequest = async (accessToken: string) => {
    const response = await fetch('https://api.x.com/2/tweets', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(tweetPayload)
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('X API error:', {
        status: response.status,
        statusText: response.statusText,
        error: errorText,
        accountName: account.accountName
      });
      
      // Try token refresh on 401 errors
      if (response.status === 401 && account.refreshToken) {
        console.log('X token expired, attempting refresh...');
        const newToken = await refreshXToken(account);
        // Retry with new token
        return await makeXRequest(newToken);
      }
      
      // Surface common auth errors more clearly
      if (response.status === 401 || response.status === 403) {
        throw new Error(`X API auth error (${response.status}): token may be expired or missing scopes. ${errorText}`);
      }
      throw new Error(`X API error (${response.status}): ${errorText}`);
    }

    return response;
  };

  const response = await makeXRequest(account.accessToken);

  const data = await response.json();
  const postId = data?.data?.id;
  const publishedUrl = postId ? constructPlatformUrl('x', postId, account) : undefined;
  
  console.log(`✓ Successfully published tweet ${postId || ''} to X account: ${account.accountName}`);
  
  return postId ? { postId, publishedUrl } : undefined;
}

/**
 * Check if YouTube access token needs refresh
 * YouTube access tokens expire in 1 hour, but refresh tokens don't expire
 * Since we set expiresAt to 1 year (for tracking), we check lastSyncAt instead
 * Refresh proactively if token is older than 45 minutes (to give 15-minute buffer)
 */
function isYouTubeTokenExpired(account: SocialAccount): boolean {
  // If no refresh token, can't refresh - return false to let API call fail naturally
  if (!account.refreshToken) {
    return false;
  }

  // Check lastSyncAt to determine if access token needs refresh
  // YouTube access tokens expire in 1 hour, so refresh if older than 45 minutes
  if (account.lastSyncAt) {
    let lastSync: Date;
    if (account.lastSyncAt instanceof Date) {
      lastSync = account.lastSyncAt;
    } else if (account.lastSyncAt && typeof account.lastSyncAt === 'object' && 'toDate' in account.lastSyncAt) {
      // Firestore Timestamp
      lastSync = (account.lastSyncAt as { toDate: () => Date }).toDate();
    } else {
      // Unknown type, assume needs refresh if we have refresh token
      return true;
    }
    
    // Refresh if token is older than 45 minutes
    // YouTube access tokens expire in 1 hour, so this gives us a 15-minute buffer
    const fortyFiveMinutesAgo = new Date(Date.now() - 45 * 60 * 1000);
    return lastSync <= fortyFiveMinutesAgo;
  }
  
  // No lastSyncAt means we don't know when token was issued, refresh to be safe
  return true;
}

/**
 * Publish to YouTube Shorts
 * YouTube Shorts requires vertical video uploads (9:16 aspect ratio, max 60 seconds)
 * We'll upload the first video from mediaUrls and automatically add #Shorts hashtag
 * If no video is provided, we'll throw an error explaining that YouTube Shorts requires video content
 */
export async function publishToYouTube(account: SocialAccount, post: ScheduledPost): Promise<{ postId?: string; publishedUrl?: string } | undefined> {
  // Proactively refresh token if expired or about to expire
  if (isYouTubeTokenExpired(account) && account.refreshToken) {
    console.log(`YouTube access token expired or expiring soon for account ${account.accountName}, refreshing...`);
    try {
      await refreshYouTubeToken(account);
      console.log(`✓ Proactively refreshed YouTube token for account ${account.accountName}`);
    } catch (refreshError) {
      // If proactive refresh fails, we'll still try to publish and let the 401 handler deal with it
      // This prevents issues if the refresh fails but the token is still valid
      console.warn(`Proactive YouTube token refresh failed, will attempt publish with current token:`, refreshError);
    }
  }

  console.log('Publishing to YouTube Shorts:', {
    accountName: account.accountName,
    accountId: account.accountId,
    hasAccessToken: !!account.accessToken,
    contentLength: post.content?.text?.length || 0,
    mediaCount: post.content?.mediaUrls?.length || 0
  });

  if (!account.accessToken) {
    console.error('No access token for YouTube Shorts account:', account.accountName);
    throw new Error(`No YouTube Shorts access token found for account: ${account.accountName}`);
  }

  const postText = post.content?.text?.trim() || '';
  const shortsHashtagRegex = /#shorts\b/i;
  const ensureShortsInTitle = (title: string) => {
    const baseTitle = title || `Short from ${new Date().toLocaleDateString()}`;
    return shortsHashtagRegex.test(baseTitle) ? baseTitle : `${baseTitle} #Shorts`.trim();
  };
  const ensureShortsInDescription = (description: string) => {
    if (!description) {
      return '#Shorts';
    }
    return shortsHashtagRegex.test(description) ? description : `${description}\n\n#Shorts`;
  };
  
  // YouTube Shorts requires video content - check if we have video media
  if (!post.content?.mediaUrls || post.content.mediaUrls.length === 0) {
    throw new Error('YouTube Shorts requires video content. Please add a video file to your post.');
  }

  // Find the first video file
  let videoPath: string | null = null;
  let videoContentType: string = 'video/mp4';

  for (const mediaUrl of post.content.mediaUrls) {
    try {
      // Extract the path from the Firebase Storage URL
      const pathMatch = mediaUrl.match(/\/o\/(.+?)\?/);
      if (!pathMatch || !pathMatch[1]) {
        console.warn(`Invalid Firebase Storage URL format: ${mediaUrl}`);
        continue;
      }

      const path = decodeURIComponent(pathMatch[1]);
      
      // Check if this is a video file
      const isVideo = /\.(mp4|mov|avi|wmv|flv|webm|mkv)$/i.test(path);
      if (!isVideo) {
        console.log(`Skipping non-video file: ${path}`);
        continue;
      }

      // Download from Firebase Storage to verify it exists and get metadata
      const bucket = admin.storage().bucket();
      const file = bucket.file(path);

      const [exists] = await file.exists();
      if (!exists) {
        console.warn(`File not found in storage: ${path}`);
        continue;
      }

      const [metadata] = await file.getMetadata();
      const contentType = metadata.contentType || 'video/mp4';

      // Use the first video file found
      videoPath = path;
      videoContentType = contentType;
      break;
    } catch (error) {
      console.error(`Error checking media file ${mediaUrl}:`, error);
      continue;
    }
  }

  if (!videoPath) {
    throw new Error('No video file found in post media. YouTube Shorts requires video content.');
  }

  console.log('Found video file:', { videoPath, videoContentType });

  // Download video from Firebase Storage
  const bucket = admin.storage().bucket();
  const file = bucket.file(videoPath);
  const [fileBuffer] = await file.download();

  console.log('Downloaded video:', {
    path: videoPath,
    size: fileBuffer.length,
    contentType: videoContentType
  });

  // Prepare video metadata for YouTube Shorts
  const videoTitle = ensureShortsInTitle(postText);
  const videoDescription = ensureShortsInDescription(postText);
  const normalizedTags =
    post.content?.hashtags
      ?.map(tag => tag.replace(/^#/, '').trim().substring(0, 30))
      .filter(Boolean) ?? [];
  if (!normalizedTags.some(tag => tag.toLowerCase() === 'shorts')) {
    normalizedTags.push('Shorts');
  }

  // YouTube Data API v3 - Resumable upload
  // Step 1: Initialize resumable upload
  const videoMetadata = {
    snippet: {
      title: videoTitle.substring(0, 100), // YouTube title limit is 100 chars
      description: videoDescription.substring(0, 5000), // YouTube description limit is 5000 chars
      tags: normalizedTags,
      categoryId: '22', // People & Blogs category
    },
    status: {
      privacyStatus: 'public', // Can be changed to 'unlisted' or 'private' if needed
    },
  };

  // Initialize resumable upload session
  const initiateResponse = await fetch(
    `https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status`,
    {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${account.accessToken}`,
        'Content-Type': 'application/json',
        'X-Upload-Content-Type': videoContentType,
        'X-Upload-Content-Length': fileBuffer.length.toString(),
      },
      body: JSON.stringify(videoMetadata),
    }
  );

  if (!initiateResponse.ok) {
    const errorText = await initiateResponse.text();
    console.error('YouTube upload initiation failed:', {
      status: initiateResponse.status,
      statusText: initiateResponse.statusText,
      error: errorText,
    });

    // Check for expired token error - try refresh first
    if (initiateResponse.status === 401 || initiateResponse.status === 403) {
      const errorTextLower = errorText.toLowerCase();
      if (errorTextLower.includes('token') && (errorTextLower.includes('expired') || errorTextLower.includes('invalid'))) {
        // Try to refresh token before marking as needing reconnection
        if (account.refreshToken) {
          try {
            console.log('YouTube token expired, attempting refresh...');
            await refreshYouTubeToken(account);
            // Retry the request with new token
            const retryResponse = await fetch(
              `https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status`,
              {
                method: 'POST',
                headers: {
                  'Authorization': `Bearer ${account.accessToken}`,
                  'Content-Type': 'application/json',
                  'X-Upload-Content-Type': videoContentType,
                  'X-Upload-Content-Length': fileBuffer.length.toString(),
                },
                body: JSON.stringify(videoMetadata),
              }
            );
            if (retryResponse.ok) {
              const retryUploadUrl = retryResponse.headers.get('Location');
              if (retryUploadUrl) {
                // Continue with upload using retryUploadUrl
                const arrayBuffer = fileBuffer.buffer.slice(
                  fileBuffer.byteOffset,
                  fileBuffer.byteOffset + fileBuffer.byteLength
                ) as ArrayBuffer;
                const uploadResponse = await fetch(retryUploadUrl, {
                  method: 'PUT',
                  headers: {
                    'Content-Type': videoContentType,
                    'Content-Length': fileBuffer.length.toString(),
                  },
                  body: arrayBuffer,
                });
                if (uploadResponse.ok) {
                  const uploadResult = await uploadResponse.json();
                  const videoId = uploadResult.id;
                  const publishedUrl = videoId ? constructPlatformUrl('youtube', videoId, account) : undefined;
                  console.log(`✓ Successfully published to YouTube channel: ${account.accountName} (after token refresh), video ID: ${videoId}`);
                  return videoId ? { postId: videoId, publishedUrl } : undefined;
                }
              }
            }
          } catch (refreshError) {
            console.error('YouTube token refresh failed:', refreshError);
          }
        }
        // If refresh failed or no refresh token, mark as needing reconnection
        const accountRef = adminDb.collection('social_accounts').doc(account.id);
        await accountRef.update({
          isActive: false,
          accessToken: admin.firestore.FieldValue.delete(),
          expiresAt: admin.firestore.FieldValue.delete(),
        });
        
        throw new Error('YouTube Shorts access token has expired. Please reconnect your YouTube Shorts account in Settings > Social Connections.');
      }
    }

    throw new Error(`YouTube API error (${initiateResponse.status}): ${errorText}`);
  }

  // Get the upload URL from Location header
  const uploadUrl = initiateResponse.headers.get('Location');
  if (!uploadUrl) {
    throw new Error('YouTube did not return an upload URL');
  }

  console.log('Initiated YouTube resumable upload, uploading video data...');

  // Step 2: Upload the video file
  // Convert Buffer to ArrayBuffer for fetch body
  const arrayBuffer = fileBuffer.buffer.slice(
    fileBuffer.byteOffset,
    fileBuffer.byteOffset + fileBuffer.byteLength
  ) as ArrayBuffer;

  const uploadResponse = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': videoContentType,
      'Content-Length': fileBuffer.length.toString(),
    },
    body: arrayBuffer,
  });

  if (!uploadResponse.ok) {
    const errorText = await uploadResponse.text();
    console.error('YouTube video upload failed:', {
      status: uploadResponse.status,
      statusText: uploadResponse.statusText,
      error: errorText,
    });
    throw new Error(`YouTube video upload failed (${uploadResponse.status}): ${errorText}`);
  }

  const uploadResult = await uploadResponse.json();
  const videoId = uploadResult.id;
  const publishedUrl = videoId ? constructPlatformUrl('youtube', videoId, account) : undefined;

  console.log(`✓ Successfully published to YouTube channel: ${account.accountName}, video ID: ${videoId}`);
  
  return videoId ? { postId: videoId, publishedUrl } : undefined;
}

/**
 * Publish to Threads
 * Threads API uses a two-step process: create container, then publish
 */
export async function publishToThreads(account: SocialAccount, post: ScheduledPost): Promise<{ postId?: string; publishedUrl?: string } | undefined> {
  console.log('Publishing to Threads:', {
    accountName: account.accountName,
    accountId: account.accountId,
    hasAccessToken: !!account.accessToken,
    expiresAt: account.expiresAt,
    contentLength: post.content?.text?.length || 0
  });

  if (!account.accessToken) {
    console.error('No access token for Threads account:', account.accountName);
    throw new Error(`No Threads access token found for account: ${account.accountName}`);
  }

  // Check token expiration before publishing
  if (isThreadsTokenExpired(account)) {
    const expiresAt = account.expiresAt instanceof Date 
      ? account.expiresAt 
      : (account.expiresAt as unknown as { toDate?: () => Date })?.toDate?.() || null;
    const expiryMessage = expiresAt && expiresAt < new Date()
      ? 'has expired'
      : expiresAt
      ? `expires on ${expiresAt.toLocaleDateString()}`
      : 'is expiring soon';
    
    throw new Error(`Threads access token ${expiryMessage}. Please reconnect your Threads account in Settings > Social Connections.`);
  }

  const postText = post.content?.text?.trim() || '';
  
  // Process media if available - Threads supports carousels with mixed images and videos
  // Per Threads API: "You may publish up to 20 images, videos, or a mix of the two in a carousel post"
  interface MediaItem {
    url: string;
    type: 'image' | 'video';
  }
  const mediaItems: MediaItem[] = [];
  
  if (post.content?.mediaUrls && post.content.mediaUrls.length > 0) {
    console.log(`Processing ${post.content.mediaUrls.length} media URLs for Threads...`);
    for (let i = 0; i < post.content.mediaUrls.length; i++) {
      const mediaUrl = post.content.mediaUrls[i];
      console.log(`Processing media ${i + 1}/${post.content.mediaUrls.length}: ${mediaUrl.substring(0, 100)}...`);
      try {
        const pathMatch = mediaUrl.match(/\/o\/(.+?)\?/);
        if (!pathMatch || !pathMatch[1]) {
          console.warn(`Skipping media ${i + 1}: Invalid Firebase Storage URL format`);
          continue;
        }

        const path = decodeURIComponent(pathMatch[1]);
        console.log(`Extracted path: ${path}`);
        const isImage = /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(path);
        const isVideo = /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i.test(path);
        
        console.log(`Media ${i + 1} type check: isImage=${isImage}, isVideo=${isVideo}`);
        
        if (!isImage && !isVideo) {
          console.warn(`Skipping media ${i + 1}: Unsupported file type (${path})`);
          continue;
        }

        const bucket = admin.storage().bucket();
        const file = bucket.file(path);
        
        const [exists] = await file.exists();
        if (!exists) {
          console.warn(`Skipping media ${i + 1}: File not found in storage: ${path}`);
          continue;
        }

        // Try to get public URL (Threads API requires publicly accessible URLs)
        // For videos especially, we need public URLs that don't expire
        let mediaUrlToUse: string | null = null;
        try {
          // First try to make file public (best for Threads API)
          await file.makePublic();
          mediaUrlToUse = `https://storage.googleapis.com/${bucket.name}/${encodeURIComponent(path)}`;
          console.log(`Made ${isVideo ? 'video' : 'image'} file public: ${mediaUrlToUse}`);
        } catch (publicError: unknown) {
          // Check if it's a uniform bucket-level access error
          const errorMessage = publicError instanceof Error ? publicError.message : String(publicError);
          if (errorMessage.includes('uniform bucket-level access')) {
            console.warn(`Cannot make ${isVideo ? 'video' : 'image'} file public (uniform bucket-level access enabled).`);
          }
          // Try signed URL if credentials are available
          if (canSignUrls()) {
            try {
              const [signedUrl] = await file.getSignedUrl({
                action: 'read',
                expires: Date.now() + 3600000, // 1 hour
              });
              mediaUrlToUse = signedUrl;
              console.warn(`Using signed URL for ${isVideo ? 'video' : 'image'} (public URL failed)`);
            } catch (signError: unknown) {
              // Only log if it's not a credential error
              const errorMessage = signError instanceof Error ? signError.message : String(signError);
              if (!errorMessage.includes('client_email') && 
                  !errorMessage.includes('Cannot sign data')) {
                console.warn(`Signed URL generation failed: ${signError}`);
              }
              // Fall through to use original URL
            }
          }
          
          // Last resort: use original URL
          if (!mediaUrlToUse) {
            mediaUrlToUse = mediaUrl;
            console.warn(`Using original URL for ${isVideo ? 'video' : 'image'} (all other methods failed)`);
          }
        }

        // Collect all media items (both images and videos)
        mediaItems.push({
          url: mediaUrlToUse,
          type: isVideo ? 'video' : 'image'
        });
        console.log(`✓ Successfully added media ${i + 1} to carousel: ${isVideo ? 'video' : 'image'}`);
      } catch (error) {
        console.error(`Error processing media file ${i + 1} (${mediaUrl.substring(0, 100)}...):`, error);
        continue;
      }
    }
    console.log(`Finished processing: ${mediaItems.length} media items collected from ${post.content.mediaUrls.length} URLs`);
  }

  // Log media processing results
  const videoCount = mediaItems.filter(m => m.type === 'video').length;
  const imageCount = mediaItems.filter(m => m.type === 'image').length;
  console.log('Threads media processing:', {
    totalMedia: mediaItems.length,
    videoCount,
    imageCount,
    willUseCarousel: mediaItems.length > 1
  });

  // Step 1: Create media container(s)
  // If we have multiple media items, create a carousel (Threads supports up to 20 items)
  // If we have a single item, create a single post
  let creationId: string;

  if (mediaItems.length === 0) {
    // Text-only post
    const containerPayload = {
      access_token: account.accessToken,
      media_type: 'TEXT',
      text: postText
    };

    const containerResponse = await fetch(`https://graph.threads.net/v1.0/${account.accountId}/threads`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(containerPayload)
    });

    if (!containerResponse.ok) {
      const errorText = await containerResponse.text();
      
      // Check for expired token error
      if (containerResponse.status === 400 && 
          (errorText.includes('Session has expired') || 
           errorText.includes('access token') && errorText.includes('expired'))) {
        // Mark account as needing reconnection
        const accountRef = adminDb.collection('social_accounts').doc(account.id);
        await accountRef.update({
          isActive: false,
          accessToken: admin.firestore.FieldValue.delete(),
          expiresAt: admin.firestore.FieldValue.delete(),
        });
        
        throw new Error(`Threads access token has expired. Please reconnect your Threads account in Settings > Social Connections.`);
      }
      
      console.error('Threads container creation error:', {
        status: containerResponse.status,
        statusText: containerResponse.statusText,
        error: errorText,
        accountName: account.accountName
      });
      throw new Error(`Threads API error (${containerResponse.status}): ${errorText}`);
    }

    const containerData = await containerResponse.json();
    creationId = containerData.id;
  } else if (mediaItems.length === 1) {
    // Single media post
    const mediaItem = mediaItems[0];
    const containerPayload: Record<string, string> = {
      access_token: account.accessToken,
      media_type: mediaItem.type === 'video' ? 'VIDEO' : 'IMAGE',
    };

    if (mediaItem.type === 'video') {
      containerPayload.video_url = mediaItem.url;
    } else {
      containerPayload.image_url = mediaItem.url;
    }

    if (postText) {
      containerPayload.caption = postText;
    }

    const containerResponse = await fetch(`https://graph.threads.net/v1.0/${account.accountId}/threads`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(containerPayload)
    });

    if (!containerResponse.ok) {
      const errorText = await containerResponse.text();
      
      // Check for expired token error
      if (containerResponse.status === 400 && 
          (errorText.includes('Session has expired') || 
           errorText.includes('access token') && errorText.includes('expired'))) {
        // Mark account as needing reconnection
        const accountRef = adminDb.collection('social_accounts').doc(account.id);
        await accountRef.update({
          isActive: false,
          accessToken: admin.firestore.FieldValue.delete(),
          expiresAt: admin.firestore.FieldValue.delete(),
        });
        
        throw new Error(`Threads access token has expired. Please reconnect your Threads account in Settings > Social Connections.`);
      }
      
      console.error('Threads container creation error:', {
        status: containerResponse.status,
        statusText: containerResponse.statusText,
        error: errorText,
        accountName: account.accountName
      });
      throw new Error(`Threads API error (${containerResponse.status}): ${errorText}`);
    }

    const containerData = await containerResponse.json();
    creationId = containerData.id;
  } else {
    // Multiple media items - create carousel
    // Step 1a: Create individual media containers with is_carousel_item=true
    console.log(`Creating carousel with ${mediaItems.length} media items...`);
    const carouselItemIds: string[] = [];

    for (let i = 0; i < mediaItems.length; i++) {
      const mediaItem = mediaItems[i];
      const itemPayload: Record<string, string> = {
        access_token: account.accessToken,
        is_carousel_item: 'true',
        media_type: mediaItem.type === 'video' ? 'VIDEO' : 'IMAGE',
      };

      if (mediaItem.type === 'video') {
        itemPayload.video_url = mediaItem.url;
      } else {
        itemPayload.image_url = mediaItem.url;
      }

      const itemResponse = await fetch(`https://graph.threads.net/v1.0/${account.accountId}/threads`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(itemPayload)
      });

      if (!itemResponse.ok) {
        const errorText = await itemResponse.text();
        
        // Check for expired token error
        if (itemResponse.status === 400 && 
            (errorText.includes('Session has expired') || 
             errorText.includes('access token') && errorText.includes('expired'))) {
          // Mark account as needing reconnection
          const accountRef = adminDb.collection('social_accounts').doc(account.id);
          await accountRef.update({
            isActive: false,
            accessToken: admin.firestore.FieldValue.delete(),
            expiresAt: admin.firestore.FieldValue.delete(),
          });
          
          throw new Error(`Threads access token has expired. Please reconnect your Threads account in Settings > Social Connections.`);
        }
        
        console.error(`Error creating carousel item container:`, errorText);
        throw new Error(`Failed to create carousel item container: ${errorText}`);
      }

      const itemData = await itemResponse.json();
      carouselItemIds.push(itemData.id);
      console.log(`Created carousel item ${carouselItemIds.length}/${mediaItems.length}: ${itemData.id}`);

      // Wait for container to be ready before creating next one
      // Threads API needs significant time to process each container
      // Videos need more time, images need less
      // Per Threads API docs: "It is recommended to wait on average 30 seconds before publishing"
      // For carousel items, we need to wait for each to be processed before creating the carousel
      if (mediaItem.type === 'video') {
        console.log(`Waiting 15 seconds for video carousel item to be processed...`);
        await new Promise(resolve => setTimeout(resolve, 15000));
      } else {
        console.log(`Waiting 10 seconds for image carousel item to be processed...`);
        await new Promise(resolve => setTimeout(resolve, 10000));
      }
    }

    // Additional wait before creating carousel container to ensure all items are fully ready
    // Per Threads API docs, containers need time to be processed before they can be used in carousel
    const hasVideoInCarousel = mediaItems.some(m => m.type === 'video');
    const finalWaitTime = hasVideoInCarousel ? 20000 : 15000; // Longer wait if carousel has videos
    console.log(`Waiting ${finalWaitTime / 1000} seconds before creating carousel container to ensure all ${mediaItems.length} items are ready...`);
    await new Promise(resolve => setTimeout(resolve, finalWaitTime));

    // Step 1b: Create carousel container
    const carouselPayload: Record<string, string> = {
      access_token: account.accessToken,
      media_type: 'CAROUSEL',
      children: carouselItemIds.join(','),
    };

    if (postText) {
      carouselPayload.text = postText;
    }

    console.log('Creating carousel container with children:', carouselItemIds);

    const carouselResponse = await fetch(`https://graph.threads.net/v1.0/${account.accountId}/threads`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(carouselPayload)
    });

    if (!carouselResponse.ok) {
      const errorText = await carouselResponse.text();
      
      // Check for expired token error
      if (carouselResponse.status === 400 && 
          (errorText.includes('Session has expired') || 
           errorText.includes('access token') && errorText.includes('expired'))) {
        // Mark account as needing reconnection
        const accountRef = adminDb.collection('social_accounts').doc(account.id);
        await accountRef.update({
          isActive: false,
          accessToken: admin.firestore.FieldValue.delete(),
          expiresAt: admin.firestore.FieldValue.delete(),
        });
        
        throw new Error(`Threads access token has expired. Please reconnect your Threads account in Settings > Social Connections.`);
      }
      
      console.error('Threads carousel container creation error:', {
        status: carouselResponse.status,
        statusText: carouselResponse.statusText,
        error: errorText,
        accountName: account.accountName
      });
      throw new Error(`Threads API error (${carouselResponse.status}): ${errorText}`);
    }

    const carouselData = await carouselResponse.json();
    creationId = carouselData.id;
    console.log('Carousel container created:', creationId);
  }

  if (!creationId) {
    console.error('Threads container response:', creationId);
    throw new Error('Failed to get container ID from Threads API');
  }

  console.log('Threads container created:', {
    creationId,
    mediaItemCount: mediaItems.length,
    isCarousel: mediaItems.length > 1
  });

  // Per Threads API docs: "It is recommended to wait on average 30 seconds before publishing"
  // Threads API needs time to process the media container before it can be published
  // For carousels and videos, wait longer; for single images, shorter wait
  const hasVideo = mediaItems.some(m => m.type === 'video');
  if (hasVideo || mediaItems.length > 1) {
    // Videos and carousels need more processing time
    const waitTime = hasVideo ? 30000 : 10000; // 30s for videos, 10s for carousel images
    console.log(`Waiting ${waitTime / 1000} seconds for container to be processed (as recommended by Threads API)...`);
    await new Promise(resolve => setTimeout(resolve, waitTime));
    console.log('✓ Wait complete, attempting to publish...');
  } else if (mediaItems.length === 1 && mediaItems[0].type === 'image') {
    console.log('Waiting 5 seconds for image container to be processed...');
    await new Promise(resolve => setTimeout(resolve, 5000)); // 5 seconds for single images
    console.log('✓ Wait complete, attempting to publish image...');
  } else {
    // Text posts don't need waiting
    console.log('Text post, no wait needed');
  }

  // Step 2: Publish the container
  const publishResponse = await fetch(`https://graph.threads.net/v1.0/${account.accountId}/threads_publish`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      creation_id: creationId,
      access_token: account.accessToken
    })
  });

  if (!publishResponse.ok) {
    const errorText = await publishResponse.text();
    
    // Check for expired token error
    if (publishResponse.status === 400 && 
        (errorText.includes('Session has expired') || 
         errorText.includes('access token') && errorText.includes('expired'))) {
      // Mark account as needing reconnection
      const accountRef = adminDb.collection('social_accounts').doc(account.id);
      await accountRef.update({
        isActive: false,
        accessToken: admin.firestore.FieldValue.delete(),
        expiresAt: admin.firestore.FieldValue.delete(),
      });
      
      throw new Error(`Threads access token has expired. Please reconnect your Threads account in Settings > Social Connections.`);
    }
    
    console.error('Threads publish error:', {
      status: publishResponse.status,
      statusText: publishResponse.statusText,
      error: errorText,
      accountName: account.accountName
    });
    throw new Error(`Threads publish error (${publishResponse.status}): ${errorText}`);
  }

  const publishData = await publishResponse.json();
  const postId = publishData.id;
  const publishedUrl = postId ? constructPlatformUrl('threads', postId, account) : undefined;
  
  console.log(`✓ Successfully published to Threads account: ${account.accountName}, post ID: ${postId || ''}`);
  
  return postId ? { postId, publishedUrl } : undefined;
}

/**
 * Publish to Facebook Page
 */
export async function publishToFacebook(account: SocialAccount, post: ScheduledPost): Promise<{ postId?: string; publishedUrl?: string } | undefined> {
  console.log('Publishing to Facebook:', {
    accountName: account.accountName,
    accountId: account.accountId,
    accountType: account.accountType,
    hasAccessToken: !!account.accessToken,
    contentLength: post.content?.text?.length || 0
  });

  if (!account.accessToken) {
    console.error('No access token for Facebook account:', account.accountName);
    throw new Error(`No Facebook access token found for account: ${account.accountName}`);
  }

  const postText = post.content?.text?.trim();
  if (!postText) {
    throw new Error('Post text is required for Facebook');
  }

  // Process media if available - Facebook supports both photos and videos
  let photoId: string | null = null;
  let videoId: string | null = null;
  let videoPublished = false; // Track if we've already published a video
  if (post.content?.mediaUrls && post.content.mediaUrls.length > 0) {
    // Find the first media file (prioritize video over image)
    for (const mediaUrl of post.content.mediaUrls) {
      try {
        const pathMatch = mediaUrl.match(/\/o\/(.+?)\?/);
        if (!pathMatch || !pathMatch[1]) {
          continue;
        }

        const path = decodeURIComponent(pathMatch[1]);
        const lastSegment = path.split('/').pop() || '';
        const isImage = /\.(jpg|jpeg|png|gif|webp|bmp)$/i.test(path);
        const isVideo = /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i.test(path);
        const originalFileName = lastSegment || (isVideo ? 'video-upload' : 'image-upload');
        
        if (!isImage && !isVideo) {
          continue;
        }

        const bucket = admin.storage().bucket();
        const file = bucket.file(path);
        
        const [exists] = await file.exists();
        if (!exists) {
          continue;
        }

        // Download media
        const [fileBuffer] = await file.download();
        const [metadata] = await file.getMetadata();
        const extension = originalFileName.includes('.') ? originalFileName.split('.').pop()?.toLowerCase() : undefined;
        const contentType = resolveMediaContentType(metadata.contentType, extension, isVideo);
        const safeFileName = ensureMediaFileName(originalFileName, extension, isVideo);

        // Convert Buffer to ArrayBuffer
        const arrayBuffer = fileBuffer.buffer.slice(
          fileBuffer.byteOffset,
          fileBuffer.byteOffset + fileBuffer.byteLength
        ) as ArrayBuffer;

        if (isVideo) {
          // Step 1: Upload and publish video directly to Facebook
          // Facebook videos must be published directly with the message, not attached to feed posts
          const formData = new FormData();
          formData.append('source', new Blob([arrayBuffer], { type: contentType }), safeFileName);
          formData.append('access_token', account.accessToken);
          formData.append('published', 'true'); // Publish directly
          formData.append('description', postText); // Post text as description
          // Also include message parameter (some Facebook API versions prefer this)
          if (postText) {
            formData.append('message', postText);
          }

          const videoUploadResponse = await fetch(
            `https://graph.facebook.com/v18.0/${account.accountId}/videos`,
            {
              method: 'POST',
              body: formData
            }
          );

          if (videoUploadResponse.ok) {
            const videoData = await videoUploadResponse.json();
            console.log('Facebook video upload response:', JSON.stringify(videoData, null, 2));
            videoId = videoData.id || videoData.video_id || videoData.post_id;
            if (!videoId) {
              console.error('Facebook video upload succeeded but no ID returned:', videoData);
              throw new Error('Facebook video upload succeeded but no post ID was returned');
            }
            videoPublished = true;
            console.log('✓ Facebook video uploaded and published successfully:', videoId);
            // For videos, we return immediately since the video is already published
            const publishedUrl = videoId ? constructPlatformUrl('facebook', videoId, account) : undefined;
            return { postId: videoId, publishedUrl };
          } else {
            const errorText = await videoUploadResponse.text();
            let errorJson = null;
            try {
              errorJson = JSON.parse(errorText);
            } catch {
              // Not JSON, use text as-is
            }
            console.error('Facebook video upload error:', {
              status: videoUploadResponse.status,
              statusText: videoUploadResponse.statusText,
              error: errorText,
              errorJson
            });
            // Don't continue - throw error so we know video upload failed
            throw new Error(`Facebook video upload failed (${videoUploadResponse.status}): ${errorText}`);
          }
        } else if (isImage) {
          // Step 1: Upload photo to Facebook
          const formData = new FormData();
          formData.append('source', new Blob([arrayBuffer], { type: contentType }), safeFileName);
          formData.append('access_token', account.accessToken);
          formData.append('published', 'false'); // Don't publish yet, we'll use it in the post

          const photoUploadResponse = await fetch(
            `https://graph.facebook.com/v18.0/${account.accountId}/photos`,
            {
              method: 'POST',
              body: formData
            }
          );

          if (photoUploadResponse.ok) {
            const photoData = await photoUploadResponse.json();
            photoId = photoData.id;
            console.log('✓ Facebook photo uploaded successfully:', photoId);
            // Don't break here - continue to check for videos
          } else {
            const errorText = await photoUploadResponse.text();
            console.error('Facebook photo upload error:', errorText);
            continue;
          }
        }
      } catch (error) {
        console.error(`Error processing media file ${mediaUrl} for Facebook:`, error);
        continue;
      }
    }
  }

  // Publish to Facebook Page using the Graph API
  // All Facebook accounts are now pages only
  // Note: Videos are already published directly above, so this only handles text-only posts or posts with photos
  if (videoPublished) {
    // Video was already published, should have returned earlier
    // This is a safety check in case we somehow reach here
    console.warn('Video was already published but reached feed post creation - this should not happen');
    return undefined;
  }
  
  const endpoint = `https://graph.facebook.com/v18.0/${account.accountId}/feed`;

  interface FacebookPayload {
    message: string;
    access_token: string;
    attached_media?: Array<{ media_fbid: string }>;
  }
  
  const payload: FacebookPayload = {
    message: postText,
    access_token: account.accessToken
  };

  // Attach photo if available (videos are handled separately above)
  if (photoId) {
    // Attach the uploaded photo to the post
    payload.attached_media = [{ media_fbid: photoId }];
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error('Facebook API error:', {
      status: response.status,
      statusText: response.statusText,
      error: errorText,
      accountName: account.accountName,
      accountType: account.accountType
    });
    
    if (response.status === 401 || response.status === 403) {
      const errorTextLower = errorText.toLowerCase();
      // Check for expired token error
      if (errorTextLower.includes('token') && (errorTextLower.includes('expired') || errorTextLower.includes('invalid') || errorTextLower.includes('session'))) {
        // Mark account as needing reconnection
        const accountRef = adminDb.collection('social_accounts').doc(account.id);
        await accountRef.update({
          isActive: false,
          accessToken: admin.firestore.FieldValue.delete(),
          expiresAt: admin.firestore.FieldValue.delete(),
        });
        
        throw new Error('Facebook access token has expired. Please reconnect your Facebook account in Settings > Social Connections.');
      }
      throw new Error(`Facebook API auth error (${response.status}): token may be expired or missing permissions. ${errorText}`);
    }
    throw new Error(`Facebook API error (${response.status}): ${errorText}`);
  }

  const data = await response.json();
  const postId = data.id;
  const publishedUrl = postId ? constructPlatformUrl('facebook', postId, account) : undefined;
  
  console.log(`✓ Successfully published to Facebook page: ${account.accountName}, post ID: ${postId || ''}`);
  
  return postId ? { postId, publishedUrl } : undefined;
}

const VIDEO_CONTENT_TYPE_MAP: Record<string, string> = {
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  avi: 'video/x-msvideo',
  wmv: 'video/x-ms-wmv',
  flv: 'video/x-flv',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  m4v: 'video/x-m4v',
  '3gp': 'video/3gpp'
};

const IMAGE_CONTENT_TYPE_MAP: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp'
};

function resolveMediaContentType(existing: string | undefined, extension: string | undefined, isVideo: boolean): string {
  const sanitizedExisting = existing && existing !== 'application/octet-stream' ? existing : undefined;
  if (sanitizedExisting) return sanitizedExisting;

  if (extension) {
    const map = isVideo ? VIDEO_CONTENT_TYPE_MAP : IMAGE_CONTENT_TYPE_MAP;
    const mapped = map[extension];
    if (mapped) return mapped;
  }

  return isVideo ? 'video/mp4' : 'image/jpeg';
}

function ensureMediaFileName(original: string, extension: string | undefined, isVideo: boolean): string {
  const baseName = original || (isVideo ? 'video-upload' : 'image-upload');
  if (extension) return baseName;

  const defaultExtension = isVideo ? 'mp4' : 'jpg';
  return `${baseName}.${defaultExtension}`;
}

/**
 * Publish to Instagram
 * Instagram Graph API uses a two-step process: create container, then publish
 */
export async function publishToInstagram(account: SocialAccount, post: ScheduledPost): Promise<{ postId?: string; publishedUrl?: string } | undefined> {
  console.log('Publishing to Instagram:', {
    accountName: account.accountName,
    accountId: account.accountId,
    hasAccessToken: !!account.accessToken,
    contentLength: post.content?.text?.length || 0,
    mediaCount: post.content?.mediaUrls?.length || 0
  });

  if (!account.accessToken) {
    console.error('No access token for Instagram account:', account.accountName);
    throw new Error(`No Instagram access token found for account: ${account.accountName}`);
  }

  // Check if token is expired or about to expire, and refresh if needed
  // Instagram tokens can be refreshed if they're at least 24 hours old but not expired
  if (isInstagramTokenExpired(account)) {
    try {
      console.log(`Instagram token for ${account.accountName} is expiring soon, refreshing...`);
      await refreshInstagramToken(account);
      console.log(`✓ Successfully refreshed Instagram token for ${account.accountName}`);
    } catch (refreshError) {
      // If refresh fails, check if it's because token is expired (can't refresh expired tokens)
      const errorMessage = refreshError instanceof Error ? refreshError.message : String(refreshError);
      if (errorMessage.includes('expired') || errorMessage.includes('cannot be refreshed')) {
        throw refreshError; // Re-throw - user needs to reconnect
      }
      // For other refresh errors, log warning but continue (might still work)
      console.warn(`Failed to refresh Instagram token, but continuing with existing token: ${errorMessage}`);
    }
  }

  const postText = post.content?.text?.trim() || '';
  const instagramAccountId = account.accountId;

  // Instagram supports photo posts, video posts, and carousel posts (multiple images)
  // For carousel posts: create individual containers for each image, then a carousel container
  // For single image/video: create a single container

  interface MediaItem {
    url: string;
    type: 'image' | 'video';
  }
  const mediaItems: MediaItem[] = [];

  // Process all media files
  if (post.content?.mediaUrls && post.content.mediaUrls.length > 0) {
    for (const mediaUrl of post.content.mediaUrls) {
      try {
        // Extract the path from the Firebase Storage URL
        const pathMatch = mediaUrl.match(/\/o\/(.+?)\?/);
        if (!pathMatch || !pathMatch[1]) {
          console.warn(`Invalid Firebase Storage URL format: ${mediaUrl}`);
          continue;
        }

        const path = decodeURIComponent(pathMatch[1]);
        
        // Check if this is a video file
        const isVideo = /\.(mp4|mov|avi|wmv|flv|webm|mkv)$/i.test(path);
        
          const bucket = admin.storage().bucket();
          const file = bucket.file(path);
          
          const [exists] = await file.exists();
          if (!exists) {
            console.warn(`File not found in storage: ${path}`);
            continue;
          }

        let publicUrl: string | null = null;

          // Try to get signed URL first (if credentials are available)
          if (canSignUrls()) {
            try {
              const [signedUrl] = await file.getSignedUrl({
                action: 'read',
                expires: Date.now() + 3600000, // 1 hour
              });
            publicUrl = signedUrl;
            } catch (signError: unknown) {
              // Only log if it's not a credential error
            const errorMessage = signError instanceof Error ? signError.message : String(signError);
            if (!errorMessage.includes('client_email') && 
                !errorMessage.includes('Cannot sign data')) {
              console.warn(`Could not generate signed URL for ${isVideo ? 'video' : 'image'}: ${signError}`);
              }
              // Fall through to try making file public
            }
          }
          
          // If we don't have a signed URL, try making the file public
        if (!publicUrl) {
            try {
              await file.makePublic();
            publicUrl = `https://storage.googleapis.com/${bucket.name}/${encodeURIComponent(path)}`;
            console.log(`Made ${isVideo ? 'video' : 'image'} file public, using public URL`);
          } catch (publicError: unknown) {
              // Check if it's a uniform bucket-level access error
            const errorMessage = publicError instanceof Error ? publicError.message : String(publicError);
            if (errorMessage.includes('uniform bucket-level access')) {
                console.warn('Cannot make file public (uniform bucket-level access enabled). Using original URL.');
                // Use original URL - it may work if the file has public read access or valid tokens
              publicUrl = mediaUrl;
              } else {
              console.error(`Could not make ${isVideo ? 'video' : 'image'} file public: ${publicError}`);
                // Last resort: use original URL (might work if token is valid)
              publicUrl = mediaUrl;
            }
          }
        }

        if (publicUrl) {
          mediaItems.push({
            url: publicUrl,
            type: isVideo ? 'video' : 'image'
          });
        }
      } catch (error) {
        console.error(`Error processing media file ${mediaUrl}:`, error);
            continue;
      }
    }
  }

  // Instagram requires at least one media item
  if (mediaItems.length === 0) {
    throw new Error('Instagram requires at least one image or video. Please add media to your post.');
  }

  const hasVideo = mediaItems.some(m => m.type === 'video');

  // Determine which API endpoint to use based on login type
  // Business Login for Instagram uses graph.instagram.com
  // Facebook Login for Business uses graph.facebook.com
  // Reference: https://developers.facebook.com/docs/instagram-platform/content-publishing/
  const isBusinessLogin = account.loginType === 'instagram_business_login';
  const apiHost = isBusinessLogin ? 'https://graph.instagram.com' : 'https://graph.facebook.com';

  let creationId: string;
  const isCarousel = mediaItems.length > 1; // Carousels support mixed images and videos

  // Helper function to handle container creation errors
  const handleContainerError = async (response: Response, errorText: string) => {
    // Check for expired token error
    if (response.status === 400 && 
        (errorText.includes('Session has expired') || 
         errorText.includes('access token') && errorText.includes('expired'))) {
      // Mark account as needing reconnection
      const accountRef = adminDb.collection('social_accounts').doc(account.id);
      await accountRef.update({
        isActive: false,
        accessToken: admin.firestore.FieldValue.delete(),
        expiresAt: admin.firestore.FieldValue.delete(),
      });
      
      throw new Error(`Instagram access token has expired. Please reconnect your Instagram account in Settings > Social Connections.`);
    }
    
    if (response.status === 401 || response.status === 403) {
      const errorTextLower = errorText.toLowerCase();
      // Check for expired token error (if not already caught above)
      if (errorTextLower.includes('token') && (errorTextLower.includes('expired') || errorTextLower.includes('invalid') || errorTextLower.includes('session'))) {
        // Mark account as needing reconnection
        const accountRef = adminDb.collection('social_accounts').doc(account.id);
        await accountRef.update({
          isActive: false,
          accessToken: admin.firestore.FieldValue.delete(),
          expiresAt: admin.firestore.FieldValue.delete(),
        });
        
        throw new Error('Instagram access token has expired. Please reconnect your Instagram account in Settings > Social Connections.');
      }
      throw new Error(`Instagram API auth error (${response.status}): token may be expired or missing permissions. ${errorText}`);
    }
    throw new Error(`Instagram API error (${response.status}): ${errorText}`);
  };

  // Helper function to wait for container to be ready
  const waitForContainerReady = async (containerId: string, isVideo: boolean): Promise<void> => {
    const maxWaitTime = isVideo ? 300000 : 120000; // 5 minutes for video, 2 minutes for image
    const pollInterval = 5000; // Check every 5 seconds
    const startTime = Date.now();
    let containerStatus = 'IN_PROGRESS';
    let statusCheckCount = 0;

    while (containerStatus !== 'FINISHED' && containerStatus !== 'PUBLISHED' && (Date.now() - startTime) < maxWaitTime) {
      await new Promise(resolve => setTimeout(resolve, pollInterval));
      statusCheckCount++;

      try {
        const statusResponse = await fetch(
          `${apiHost}/v18.0/${containerId}?fields=status_code,status&access_token=${account.accessToken}`
        );

        if (statusResponse.ok) {
          const statusData = await statusResponse.json();
          containerStatus = statusData.status_code || statusData.status || 'IN_PROGRESS';
          
          if (statusCheckCount % 6 === 0) { // Log every 30 seconds
            console.log(`Container ${containerId} status check ${statusCheckCount}: ${containerStatus} (${Math.floor((Date.now() - startTime) / 1000)}s elapsed)`);
          }

          if (containerStatus === 'FINISHED' || containerStatus === 'PUBLISHED') {
            console.log(`✓ Container ${containerId} is ready after ${Math.floor((Date.now() - startTime) / 1000)}s`);
            return;
          }

          if (containerStatus === 'ERROR') {
            throw new Error(`Instagram container ${containerId} processing failed. The media may be invalid or corrupted.`);
          }
        }
      } catch (statusError) {
        // Continue polling on error
        if (statusCheckCount % 6 === 0) {
          const errorMsg = statusError instanceof Error ? statusError.message : String(statusError);
          console.warn(`Status check error for ${containerId}: ${errorMsg}, continuing to poll...`);
        }
      }
    }

    if (containerStatus !== 'FINISHED' && containerStatus !== 'PUBLISHED') {
      console.warn(`Container ${containerId} not ready after ${Math.floor((Date.now() - startTime) / 1000)}s (status: ${containerStatus}), continuing anyway...`);
    }
  };

  if (isCarousel) {
    // Step 1a: Create individual carousel item containers
    const imageCount = mediaItems.filter(m => m.type === 'image').length;
    const videoCount = mediaItems.filter(m => m.type === 'video').length;
    console.log(`Creating Instagram carousel with ${mediaItems.length} items (${imageCount} images, ${videoCount} videos)...`);
    const carouselItemIds: string[] = [];

    for (let i = 0; i < mediaItems.length; i++) {
      const mediaItem = mediaItems[i];
      const itemPayload: Record<string, string> = {
        access_token: account.accessToken,
        is_carousel_item: 'true',
      };

      if (mediaItem.type === 'video') {
        // For videos in carousel, use REELS media type
        itemPayload.media_type = 'REELS';
        itemPayload.video_url = mediaItem.url;
      } else {
        // For images in carousel
        itemPayload.image_url = mediaItem.url;
      }

      const itemResponse = await fetch(
        `${apiHost}/v18.0/${instagramAccountId}/media`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(itemPayload),
        }
      );

      if (!itemResponse.ok) {
        const errorText = await itemResponse.text();
        console.error(`Error creating carousel item container ${i + 1}:`, {
          status: itemResponse.status,
          statusText: itemResponse.statusText,
          error: errorText,
          accountName: account.accountName
        });
        await handleContainerError(itemResponse, errorText);
      }

      const itemData = await itemResponse.json();
      const itemId = itemData.id;
      if (!itemId) {
        throw new Error(`Failed to get container ID for carousel item ${i + 1}`);
      }

      carouselItemIds.push(itemId);
      console.log(`Created carousel item ${carouselItemIds.length}/${mediaItems.length} (${mediaItem.type}): ${itemId}`);

      // Wait for container to be ready before creating next one
      // Videos take longer to process
      await waitForContainerReady(itemId, mediaItem.type === 'video');
      
      // Additional small wait between items
      if (i < mediaItems.length - 1) {
        await new Promise(resolve => setTimeout(resolve, 2000)); // 2 seconds between items
      }
    }

    // Step 1b: Create carousel container
    const carouselPayload: Record<string, string> = {
    access_token: account.accessToken,
      media_type: 'CAROUSEL',
      children: carouselItemIds.join(','),
  };

    if (postText) {
      carouselPayload.caption = postText;
    }

    console.log('Creating Instagram carousel container with children:', carouselItemIds);

    const carouselResponse = await fetch(
      `${apiHost}/v18.0/${instagramAccountId}/media`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(carouselPayload),
      }
    );

    if (!carouselResponse.ok) {
      const errorText = await carouselResponse.text();
      console.error('Instagram carousel container creation error:', {
        status: carouselResponse.status,
        statusText: carouselResponse.statusText,
        error: errorText,
        accountName: account.accountName
      });
      await handleContainerError(carouselResponse, errorText);
    }

    const carouselData = await carouselResponse.json();
    creationId = carouselData.id;

    if (!creationId) {
      throw new Error('Failed to get carousel container ID from Instagram API');
    }

    console.log('Instagram carousel container created:', creationId);
  } else {
    // Single media item - create a single container
    const mediaItem = mediaItems[0];
    const containerPayload: Record<string, string> = {
      access_token: account.accessToken,
    };

    if (mediaItem.type === 'video') {
      // Use REELS for single videos (VIDEO type is obsolete)
      containerPayload.media_type = 'REELS';
      containerPayload.video_url = mediaItem.url;
    } else {
      containerPayload.image_url = mediaItem.url;
    }

    if (postText) {
      containerPayload.caption = postText;
    }
  
  console.log('Creating Instagram media container...', {
      mediaType: mediaItem.type === 'video' ? 'REELS' : 'IMAGE',
    hasCaption: !!postText,
    accountId: instagramAccountId,
    loginType: isBusinessLogin ? 'Business Login for Instagram' : 'Facebook Login for Business',
    apiHost
  });

  const containerResponse = await fetch(
    `${apiHost}/v18.0/${instagramAccountId}/media`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(containerPayload),
    }
  );

  if (!containerResponse.ok) {
    const errorText = await containerResponse.text();
    console.error('Instagram container creation error:', {
      status: containerResponse.status,
      statusText: containerResponse.statusText,
      error: errorText,
      accountName: account.accountName
    });
      await handleContainerError(containerResponse, errorText);
    }

    const containerData = await containerResponse.json();
    creationId = containerData.id;

    if (!creationId) {
      throw new Error('Failed to get container ID from Instagram API');
    }

    console.log('Instagram container created:', creationId);
  }

  // Step 2: Wait for container to be ready before publishing
  // For carousels, we already waited for each item, but need to wait for the carousel container itself
  // For single items, wait for the container to be ready
  await waitForContainerReady(creationId, hasVideo);

  // Step 3: Publish the container
  const publishPayload = {
    creation_id: creationId,
    access_token: account.accessToken,
  };

  console.log('Publishing Instagram container...');

  const publishResponse = await fetch(
    `${apiHost}/v18.0/${instagramAccountId}/media_publish`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(publishPayload),
    }
  );

  if (!publishResponse.ok) {
    const errorText = await publishResponse.text();
    console.error('Instagram publish error:', {
      status: publishResponse.status,
      statusText: publishResponse.statusText,
      error: errorText,
      accountName: account.accountName,
      creationId,
      isCarousel
    });
    
    // Check for "Media ID is not available" error (code 9007) - this is transient
    if (publishResponse.status === 400) {
      try {
        const errorData = JSON.parse(errorText);
        const errorObj = errorData.error || {};
        if (errorObj.code === 9007 || errorObj.error_subcode === 2207027) {
          // This is a transient error - media isn't ready yet
          // Wait a bit more and retry once
          console.log('Media not ready yet, waiting 30 seconds and retrying...');
          await new Promise(resolve => setTimeout(resolve, 30000));
          
          const retryResponse = await fetch(
            `${apiHost}/v18.0/${instagramAccountId}/media_publish`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
              },
              body: JSON.stringify(publishPayload),
            }
          );

          if (retryResponse.ok) {
            const retryData = await retryResponse.json();
            const postId = retryData.id;
            
            // Fetch the permalink from Instagram API (contains the correct shortcode)
            let publishedUrl: string | undefined;
            if (postId) {
              try {
                const permalinkResponse = await fetch(
                  `${apiHost}/v18.0/${postId}?fields=permalink&access_token=${account.accessToken}`
                );
                
                if (permalinkResponse.ok) {
                  const permalinkData = await permalinkResponse.json();
                  publishedUrl = permalinkData.permalink;
                  console.log(`✓ Fetched Instagram permalink after retry: ${publishedUrl}`);
                } else {
                  console.warn(`Failed to fetch Instagram permalink for post ${postId} after retry, using constructed URL`);
                  // Fallback to constructed URL
                  publishedUrl = constructPlatformUrl('instagram', postId, account);
                }
              } catch (permalinkError) {
                console.warn(`Error fetching Instagram permalink after retry: ${permalinkError}, using constructed URL`);
                // Fallback to constructed URL
                publishedUrl = constructPlatformUrl('instagram', postId, account);
              }
            }
            
            console.log(`✓ Successfully published to Instagram account after retry: ${account.accountName}, post ID: ${postId || ''}`);
            return postId ? { postId, publishedUrl } : undefined;
          } else {
            const retryErrorText = await retryResponse.text();
            throw new Error(`Instagram publish error after retry (${retryResponse.status}): ${retryErrorText}`);
          }
        }
      } catch {
        // If we can't parse the error, continue with normal error handling
      }
    }
    
    // Check for expired token error
    if (publishResponse.status === 400 || publishResponse.status === 401 || publishResponse.status === 403) {
      const errorTextLower = errorText.toLowerCase();
      if (errorTextLower.includes('session has expired') || 
          (errorTextLower.includes('access token') && errorTextLower.includes('expired')) ||
          errorTextLower.includes('token') && errorTextLower.includes('invalid')) {
        // Mark account as needing reconnection
        const accountRef = adminDb.collection('social_accounts').doc(account.id);
        await accountRef.update({
          isActive: false,
          accessToken: admin.firestore.FieldValue.delete(),
          expiresAt: admin.firestore.FieldValue.delete(),
        });
        
        throw new Error('Instagram access token has expired. Please reconnect your Instagram account in Settings > Social Connections.');
      }
    }
    
    throw new Error(`Instagram publish error (${publishResponse.status}): ${errorText}`);
  }

  const publishData = await publishResponse.json();
  const postId = publishData.id;
  
  // Fetch the permalink from Instagram API (contains the correct shortcode)
  let publishedUrl: string | undefined;
  if (postId) {
    try {
      const permalinkResponse = await fetch(
        `${apiHost}/v18.0/${postId}?fields=permalink&access_token=${account.accessToken}`
      );
      
      if (permalinkResponse.ok) {
        const permalinkData = await permalinkResponse.json();
        publishedUrl = permalinkData.permalink;
        console.log(`✓ Fetched Instagram permalink: ${publishedUrl}`);
      } else {
        console.warn(`Failed to fetch Instagram permalink for post ${postId}, using constructed URL`);
        // Fallback to constructed URL
        publishedUrl = constructPlatformUrl('instagram', postId, account);
      }
    } catch (permalinkError) {
      console.warn(`Error fetching Instagram permalink: ${permalinkError}, using constructed URL`);
      // Fallback to constructed URL
      publishedUrl = constructPlatformUrl('instagram', postId, account);
    }
  }
  
  console.log(`✓ Successfully published to Instagram account: ${account.accountName}, post ID: ${postId || ''}`);
  
  return postId ? { postId, publishedUrl } : undefined;
}

/**
 * Check if Reddit access token needs refresh
 * Reddit access tokens expire in 1 day (24 hours), but refresh tokens don't expire
 * Since we set expiresAt to 1 year (for tracking), we check lastSyncAt instead
 * Refresh proactively if token is older than 20 hours (to give 4-hour buffer)
 */
function isRedditTokenExpired(account: SocialAccount): boolean {
  // If no refresh token, can't refresh - return false to let API call fail naturally
  if (!account.refreshToken) {
    return false;
  }

  // Check lastSyncAt to determine if access token needs refresh
  // Reddit access tokens expire in 24 hours, so refresh if older than 20 hours
  if (account.lastSyncAt) {
    let lastSync: Date;
    if (account.lastSyncAt instanceof Date) {
      lastSync = account.lastSyncAt;
    } else if (account.lastSyncAt && typeof account.lastSyncAt === 'object' && 'toDate' in account.lastSyncAt) {
      // Firestore Timestamp
      lastSync = (account.lastSyncAt as { toDate: () => Date }).toDate();
    } else {
      // Unknown type, assume needs refresh if we have refresh token
      return true;
    }
    
    // Refresh if token is older than 20 hours
    // Reddit access tokens expire in 24 hours, so this gives us a 4-hour buffer
    const twentyHoursAgo = new Date(Date.now() - 20 * 60 * 60 * 1000);
    return lastSync <= twentyHoursAgo;
  }
  
  // No lastSyncAt means we don't know when token was issued, refresh to be safe
  return true;
}

/**
 * Publish to Reddit
 * Reddit API allows posting to subreddits. We'll post as a text post.
 * Note: Reddit requires the subreddit to be specified. For now, we'll use the user's profile
 * or allow it to be configured later via post content metadata.
 */
export async function publishToReddit(account: SocialAccount, post: ScheduledPost): Promise<{ postId?: string; publishedUrl?: string } | undefined> {
  // Proactively refresh token if expired or about to expire
  if (isRedditTokenExpired(account) && account.refreshToken) {
    console.log(`Reddit access token expired or expiring soon for account ${account.accountName}, refreshing...`);
    try {
      await refreshRedditToken(account);
      console.log(`✓ Proactively refreshed Reddit token for account ${account.accountName}`);
    } catch (refreshError) {
      // If proactive refresh fails, we'll still try to publish and let the 401 handler deal with it
      // This prevents issues if the refresh fails but the token is still valid
      console.warn(`Proactive Reddit token refresh failed, will attempt publish with current token:`, refreshError);
    }
  }

  console.log('Publishing to Reddit:', {
    accountName: account.accountName,
    accountId: account.accountId,
    hasAccessToken: !!account.accessToken,
    contentLength: post.content?.text?.length || 0
  });

  if (!account.accessToken) {
    console.error('No access token for Reddit account:', account.accountName);
    throw new Error(`No Reddit access token found for account: ${account.accountName}`);
  }

  const postText = post.content?.text?.trim();
  if (!postText) {
    throw new Error('Post text is required for Reddit');
  }

  // Extract subreddit from post content if mentioned (format: r/subreddit)
  // For now, we'll post to the user's profile subreddit (u_username)
  // In a future enhancement, users can specify subreddit in the post content
  let subreddit = `u_${account.accountName}`; // Post to user profile as default
  
  // Try to extract subreddit from text (look for r/subreddit pattern)
  const subredditMatch = postText.match(/\br\/(\w+)/i);
  if (subredditMatch && subredditMatch[1]) {
    subreddit = subredditMatch[1];
  }

  const clientId = process.env.REDDIT_CLIENT_ID || '';
  const userAgent = `${process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'}/1.0 by ${clientId}`;

  // Check if we have media files - Reddit supports images and videos
  let hasImage = false;
  let hasVideo = false;
  let imageData: { buffer: Buffer; contentType: string; path: string } | null = null;
  let videoData: { buffer: Buffer; contentType: string; path: string } | null = null;
  
  if (post.content?.mediaUrls && post.content.mediaUrls.length > 0) {
    // Find the first media file (prioritize video over image)
    for (const mediaUrl of post.content.mediaUrls) {
      try {
        const pathMatch = mediaUrl.match(/\/o\/(.+?)\?/);
        if (!pathMatch || !pathMatch[1]) {
          continue;
        }

        const path = decodeURIComponent(pathMatch[1]);
        const isImage = /\.(jpg|jpeg|png|gif|webp|bmp)$/i.test(path);
        const isVideo = /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i.test(path);
        
        if (!isImage && !isVideo) {
          continue;
        }

        const bucket = admin.storage().bucket();
        const file = bucket.file(path);
        
        const [exists] = await file.exists();
        if (!exists) {
          continue;
        }

        // Download media as buffer
        const [fileBuffer] = await file.download();
        const [metadata] = await file.getMetadata();
        const contentType = metadata.contentType || (isVideo ? 'video/mp4' : 'image/jpeg');

        if (isVideo) {
          videoData = { buffer: fileBuffer, contentType, path };
          hasVideo = true;
          break; // Use first video
        } else if (isImage && !hasVideo) {
          imageData = { buffer: fileBuffer, contentType, path };
          hasImage = true;
        }
      } catch (error) {
        console.error(`Error processing media file ${mediaUrl} for Reddit:`, error);
        continue;
      }
    }
  }

  // Reddit API endpoint for submitting a post
  // For images/videos, we need to use imgur API or upload directly to Reddit
  // Reddit doesn't allow direct media URLs from external domains (they get banned)
  // We'll use Reddit's image upload endpoint or video upload
  let submitData: URLSearchParams;
  
  if (hasVideo && videoData) {
    // Upload video to Reddit (similar to image upload)
    try {
      // Convert video to base64 (for smaller videos) or use hosting service
      // Reddit video upload requires using Reddit's video upload API
      // For now, we'll use Imgur or make public and use URL
      let videoUrl: string | null = null;
      
      // Try Imgur if API key is available (Imgur supports videos)
      if (process.env.IMGUR_CLIENT_ID && videoData.buffer.length < 200 * 1024 * 1024) { // 200MB limit
        try {
          const base64Video = videoData.buffer.toString('base64');
          const imgurResponse = await fetch('https://api.imgur.com/3/video', {
            method: 'POST',
            headers: {
              'Authorization': `Client-ID ${process.env.IMGUR_CLIENT_ID}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              video: base64Video,
              type: 'base64'
            })
          });

          if (imgurResponse.ok) {
            const imgurData = await imgurResponse.json();
            videoUrl = imgurData.data?.link;
          }
        } catch (imgurError) {
          console.warn('Imgur video upload failed:', imgurError);
        }
      }
      
      // If Imgur failed or not available, make file public and use public URL
      if (!videoUrl && videoData) {
        try {
          const bucket = admin.storage().bucket();
          const file = bucket.file(videoData.path);
          
          // Make file public
          await file.makePublic();
          videoUrl = `https://storage.googleapis.com/${bucket.name}/${encodeURIComponent(videoData.path)}`;
          console.log('Made Reddit video public, using public URL');
        } catch (error: unknown) {
          // Check if it's a uniform bucket-level access error
          const errorMessage = error instanceof Error ? error.message : String(error);
          if (errorMessage.includes('uniform bucket-level access')) {
            console.warn('Cannot make Reddit video public (uniform bucket-level access enabled). Video upload may fail.');
          } else {
            console.error('Error creating public video URL for Reddit:', error);
          }
          hasVideo = false;
        }
      }
      
      if (videoUrl) {
        submitData = new URLSearchParams({
          sr: subreddit,
          kind: 'link',
          title: postText.substring(0, 300),
          url: videoUrl,
          api_type: 'json',
        });
      } else {
        // If video upload failed, fall back to text post
        hasVideo = false;
      }
    } catch (error) {
      console.error('Error uploading video to Imgur for Reddit:', error);
      hasVideo = false;
    }
  }
  
  if (!hasVideo && hasImage && imageData) {
    // Upload image to Reddit first using imgur API (free alternative) or Reddit's own image hosting
    // For now, we'll convert to base64 and use Reddit's image upload
    try {
      // Convert image to base64
      const base64Image = imageData.buffer.toString('base64');
      
      // Reddit requires uploading image to a hosting service
      // Try Imgur first (if API key is available), otherwise use a temporary public URL
      let imageUrl: string | null = null;
      
      // Try Imgur if API key is available
      if (process.env.IMGUR_CLIENT_ID) {
        try {
          const imgurResponse = await fetch('https://api.imgur.com/3/image', {
            method: 'POST',
            headers: {
              'Authorization': `Client-ID ${process.env.IMGUR_CLIENT_ID}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              image: base64Image,
              type: 'base64'
            })
          });

          if (imgurResponse.ok) {
            const imgurData = await imgurResponse.json();
            imageUrl = imgurData.data?.link;
          }
        } catch (imgurError) {
          console.warn('Imgur upload failed:', imgurError);
        }
      }
      
      // If Imgur failed or not available, make file public and use public URL
      if (!imageUrl && imageData) {
        try {
          const bucket = admin.storage().bucket();
          const file = bucket.file(imageData.path);
          
          // Make file public
          await file.makePublic();
          imageUrl = `https://storage.googleapis.com/${bucket.name}/${encodeURIComponent(imageData.path)}`;
          console.log('Made Reddit image public, using public URL');
        } catch (error: unknown) {
          // Check if it's a uniform bucket-level access error
          const errorMessage = error instanceof Error ? error.message : String(error);
          if (errorMessage.includes('uniform bucket-level access')) {
            console.warn('Cannot make Reddit image public (uniform bucket-level access enabled). Image upload may fail.');
          } else {
            console.error('Error creating public image URL for Reddit:', error);
          }
          hasImage = false;
        }
      }
      
      if (imageUrl) {
        submitData = new URLSearchParams({
          sr: subreddit,
          kind: 'link',
          title: postText.substring(0, 300),
          url: imageUrl,
          api_type: 'json',
        });
      }
    } catch (error) {
      console.error('Error uploading image to Imgur for Reddit:', error);
      hasImage = false;
    }
  }

  if (!hasImage) {
    // Text-only post
    submitData = new URLSearchParams({
      sr: subreddit,
      kind: 'self',
      title: postText.substring(0, 300),
      text: postText.substring(0, 40000),
      api_type: 'json',
    });
  }

  // Helper function to make API request with token refresh on 401
  const makeRedditRequest = async (accessToken: string) => {
    const response = await fetch('https://oauth.reddit.com/api/submit', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': userAgent,
      },
      body: submitData.toString(),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('Reddit API error:', {
        status: response.status,
        statusText: response.statusText,
        error: errorText,
        accountName: account.accountName,
      });
      
      // Try token refresh on 401 errors
      if (response.status === 401 && account.refreshToken) {
        console.log('Reddit token expired, attempting refresh...');
        const newToken = await refreshRedditToken(account);
        // Retry with new token
        return await makeRedditRequest(newToken);
      }
      
      if (response.status === 401 || response.status === 403) {
        const errorTextLower = errorText.toLowerCase();
        // Check for expired token error (after refresh attempt failed)
        if (errorTextLower.includes('token') && (errorTextLower.includes('expired') || errorTextLower.includes('invalid'))) {
          // Mark account as needing reconnection
          const accountRef = adminDb.collection('social_accounts').doc(account.id);
          await accountRef.update({
            isActive: false,
            accessToken: admin.firestore.FieldValue.delete(),
            expiresAt: admin.firestore.FieldValue.delete(),
          });
          
          throw new Error('Reddit access token has expired. Please reconnect your Reddit account in Settings > Social Connections.');
        }
        throw new Error(`Reddit API auth error (${response.status}): token may be expired or missing permissions. ${errorText}`);
      }
      throw new Error(`Reddit API error (${response.status}): ${errorText}`);
    }

    return response;
  };

  const response = await makeRedditRequest(account.accessToken);

  const data = await response.json();
  
  // Reddit API returns {json: {data: {id: ...}}}
  const postId = data?.json?.data?.id || data?.data?.id;
  const publishedUrl = postId ? constructPlatformUrl('reddit', postId, account, subreddit) : undefined;
  
  console.log(`✓ Successfully published to Reddit (${subreddit}): ${account.accountName}, post ID: ${postId || ''}`);
  
  return postId ? { postId, publishedUrl } : undefined;
}

/**
 * Publish to TikTok
 * TikTok Content Posting API requires video upload
 * Docs: https://developers.tiktok.com/doc/content-posting-api-overview/
 */
export async function publishToTikTok(account: SocialAccount, post: ScheduledPost): Promise<{ postId?: string; publishedUrl?: string } | undefined> {
  // Proactively refresh token if expired or about to expire
  try {
    await ensureValidToken(account, 'tiktok');
  } catch (error) {
    console.warn('TikTok token refresh failed, will attempt publish with current token:', error);
  }

  console.log('Publishing to TikTok:', {
    accountName: account.accountName,
    accountId: account.accountId,
    hasAccessToken: !!account.accessToken,
    contentLength: post.content?.text?.length || 0,
    mediaCount: post.content?.mediaUrls?.length || 0
  });

  if (!account.accessToken) {
    console.error('No access token for TikTok account:', account.accountName);
    throw new Error(`No TikTok access token found for account: ${account.accountName}`);
  }

  const postText = post.content?.text?.trim() || '';
  
  // TikTok requires video content - check if we have video media
  if (!post.content?.mediaUrls || post.content.mediaUrls.length === 0) {
    throw new Error('TikTok requires video content. Please add a video file to your post.');
  }

  // Find the first video file
  let videoPath: string | null = null;
  let videoContentType: string = 'video/mp4';

  for (const mediaUrl of post.content.mediaUrls) {
    try {
      // Extract the path from the Firebase Storage URL
      const pathMatch = mediaUrl.match(/\/o\/(.+?)\?/);
      if (!pathMatch || !pathMatch[1]) {
        console.warn(`Invalid Firebase Storage URL format: ${mediaUrl}`);
        continue;
      }

      const path = decodeURIComponent(pathMatch[1]);
      
      // Check if this is a video file
      const isVideo = /\.(mp4|mov|avi|wmv|flv|webm|mkv)$/i.test(path);
      if (!isVideo) {
        console.log(`Skipping non-video file: ${path}`);
        continue;
      }

      // Download from Firebase Storage to verify it exists and get metadata
      const bucket = admin.storage().bucket();
      const file = bucket.file(path);

      const [exists] = await file.exists();
      if (!exists) {
        console.warn(`File not found in storage: ${path}`);
        continue;
      }

      const [metadata] = await file.getMetadata();
      const contentType = metadata.contentType || 'video/mp4';

      // Use the first video file found
      videoPath = path;
      videoContentType = contentType;
      break;
    } catch (error) {
      console.error(`Error checking media file ${mediaUrl}:`, error);
      continue;
    }
  }

  if (!videoPath) {
    throw new Error('No video file found in post media. TikTok requires video content.');
  }

  console.log('Found video file:', { videoPath, videoContentType });

  // Download video from Firebase Storage
  const bucket = admin.storage().bucket();
  const file = bucket.file(videoPath);
  const [fileBuffer] = await file.download();

  console.log('Downloaded video:', {
    path: videoPath,
    size: fileBuffer.length,
    contentType: videoContentType
  });

  // TikTok Content Posting API v2
  // Step 1: Initialize upload to get upload URL
  // Docs: https://developers.tiktok.com/doc/content-posting-api-v2-init-upload/
  const initUploadResponse = await fetch(
    'https://open.tiktokapis.com/v2/post/publish/video/init/',
    {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${account.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        source_info: {
          source: 'FILE_UPLOAD',
          video_size: fileBuffer.length,
          chunk_size: 10000000, // 10MB chunks
          total_chunk_count: Math.ceil(fileBuffer.length / 10000000),
        },
        post_info: {
          title: postText.substring(0, 150), // TikTok title limit is 150 chars
          privacy_level: 'PUBLIC_TO_EVERYONE', // Can be 'PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'SELF_ONLY'
          disable_duet: false,
          disable_comment: false,
          disable_stitch: false,
          video_cover_timestamp_ms: 1000, // First second of video
        },
      }),
    }
  );

  if (!initUploadResponse.ok) {
    const errorText = await initUploadResponse.text();
    console.error('TikTok upload initialization failed:', {
      status: initUploadResponse.status,
      statusText: initUploadResponse.statusText,
      error: errorText,
    });

    // Check for expired token error
    if (initUploadResponse.status === 401 || initUploadResponse.status === 403) {
      const errorTextLower = errorText.toLowerCase();
      if (errorTextLower.includes('token') && (errorTextLower.includes('expired') || errorTextLower.includes('invalid'))) {
        // Try to refresh token before marking as needing reconnection
        if (account.refreshToken) {
          try {
            console.log('TikTok token expired, attempting refresh...');
            await refreshTikTokToken(account);
            // Retry the request with new token - would need to reconstruct the request
            // For now, throw error to retry at higher level
            throw new Error('TikTok token was refreshed, please retry the request');
          } catch (refreshError) {
            if (refreshError instanceof Error && refreshError.message.includes('refreshed')) {
              throw refreshError; // Re-throw to allow retry
            }
            console.error('TikTok token refresh failed:', refreshError);
          }
        }
        // If refresh failed or no refresh token, mark as needing reconnection
        const accountRef = adminDb.collection('social_accounts').doc(account.id);
        await accountRef.update({
          isActive: false,
          accessToken: admin.firestore.FieldValue.delete(),
          expiresAt: admin.firestore.FieldValue.delete(),
        });
        
        throw new Error('TikTok access token has expired. Please reconnect your TikTok account in Settings > Social Connections.');
      }
    }

    throw new Error(`TikTok API error (${initUploadResponse.status}): ${errorText}`);
  }

  const initData = await initUploadResponse.json();
  const uploadUrl = initData.data?.upload_url || initData.upload_url;
  const publishId = initData.data?.publish_id || initData.publish_id;

  if (!uploadUrl || !publishId) {
    throw new Error('TikTok did not return upload URL or publish ID');
  }

  console.log('TikTok upload initialized:', { uploadUrl, publishId });

  // Step 2: Upload the video file in chunks
  // Convert Buffer to ArrayBuffer for fetch body
  const arrayBuffer = fileBuffer.buffer.slice(
    fileBuffer.byteOffset,
    fileBuffer.byteOffset + fileBuffer.byteLength
  ) as ArrayBuffer;

  const uploadResponse = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': videoContentType,
      'Content-Length': fileBuffer.length.toString(),
    },
    body: arrayBuffer,
  });

  if (!uploadResponse.ok) {
    const errorText = await uploadResponse.text();
    console.error('TikTok video upload failed:', {
      status: uploadResponse.status,
      statusText: uploadResponse.statusText,
      error: errorText,
    });
    throw new Error(`TikTok video upload failed (${uploadResponse.status}): ${errorText}`);
  }

  console.log('Video uploaded to TikTok successfully');

  // Step 3: Query upload status until ready
  // Docs: https://developers.tiktok.com/doc/content-posting-api-v2-query-video/
  let uploadStatus = 'PROCESSING';
  let attempts = 0;
  const maxAttempts = 30; // Wait up to 5 minutes (30 * 10 seconds)

  while (uploadStatus === 'PROCESSING' && attempts < maxAttempts) {
    await new Promise(resolve => setTimeout(resolve, 10000)); // Wait 10 seconds
    attempts++;

    const statusResponse = await fetch(
      `https://open.tiktokapis.com/v2/post/publish/status/fetch/?publish_id=${publishId}`,
      {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${account.accessToken}`,
        },
      }
    );

    if (!statusResponse.ok) {
      const errorText = await statusResponse.text();
      console.error('TikTok status check failed:', errorText);
      throw new Error(`TikTok status check failed (${statusResponse.status}): ${errorText}`);
    }

    const statusData = await statusResponse.json();
    uploadStatus = statusData.data?.status || statusData.status;

    console.log(`TikTok upload status (attempt ${attempts}):`, uploadStatus);

    if (uploadStatus === 'PUBLISHED') {
      const videoId = statusData.data?.video_id || statusData.video_id || publishId;
      const publishedUrl = videoId ? constructPlatformUrl('tiktok', videoId, account) : undefined;
      
      console.log(`✓ Successfully published to TikTok account: ${account.accountName}, video ID: ${videoId}`);
      
      return videoId ? { postId: videoId, publishedUrl } : undefined;
    } else if (uploadStatus === 'FAILED') {
      const failureReason = statusData.data?.fail_reason || statusData.fail_reason || 'Unknown error';
      throw new Error(`TikTok upload failed: ${failureReason}`);
    }
  }

  if (uploadStatus === 'PROCESSING') {
    throw new Error('TikTok video processing timed out. The video may still be processing.');
  }

  throw new Error(`Unexpected TikTok upload status: ${uploadStatus}`);
}

/**
 * Publish to Pinterest
 * Pinterest API allows creating pins on boards
 * Docs: https://developers.pinterest.com/docs/api/v5/#operation/pins/create
 * Note: Pinterest requires an image URL and a board ID
 */
export async function publishToPinterest(account: SocialAccount, post: ScheduledPost): Promise<{ postId?: string; publishedUrl?: string } | undefined> {
  // Check if we're using sandbox API
  const apiBaseUrl = getPinterestApiBaseUrl();
  const isSandbox = apiBaseUrl.includes('sandbox');
  
  // In sandbox mode, try to refresh token to ensure we have a sandbox-compatible token
  // Production tokens won't work with sandbox API
  // If refresh fails with token mismatch error, we'll handle it below
  if (isSandbox && account.refreshToken) {
    try {
      console.log('Sandbox mode detected, refreshing token to ensure sandbox compatibility...');
      await refreshPinterestToken(account);
      console.log('✓ Token refreshed for sandbox API');
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      // If it's a token mismatch error, don't continue - the account needs reconnection
      if (errorMessage.includes('sandbox-compatible') || errorMessage.includes('authorization grant is invalid')) {
        throw error; // Re-throw to be handled by error handler below
      }
      console.warn('Pinterest token refresh failed in sandbox mode:', error);
      // Continue - will try with current token and handle 401 below
    }
  } else {
    // In production mode, use normal token validation
    try {
      await ensureValidToken(account, 'pinterest');
    } catch (error) {
      console.warn('Pinterest token refresh failed, will attempt publish with current token:', error);
    }
  }

  console.log('Publishing to Pinterest:', {
    accountName: account.accountName,
    accountId: account.accountId,
    hasAccessToken: !!account.accessToken,
    contentLength: post.content?.text?.length || 0,
    mediaCount: post.content?.mediaUrls?.length || 0
  });

  if (!account.accessToken) {
    console.error('No access token for Pinterest account:', account.accountName);
    throw new Error(`No Pinterest access token found for account: ${account.accountName}`);
  }

  const postText = post.content?.text?.trim() || '';
  
  // Pinterest requires an image - check if we have media files
  if (!post.content?.mediaUrls || post.content.mediaUrls.length === 0) {
    throw new Error('Pinterest requires an image. Please add an image to your post.');
  }

  // Find the first image file
  let imageUrl: string | null = null;

  for (const mediaUrl of post.content.mediaUrls) {
    try {
      // Extract the path from the Firebase Storage URL
      const pathMatch = mediaUrl.match(/\/o\/(.+?)\?/);
      if (!pathMatch || !pathMatch[1]) {
        console.warn(`Invalid Firebase Storage URL format: ${mediaUrl}`);
        continue;
      }

      const path = decodeURIComponent(pathMatch[1]);
      
      // Check if this is an image file
      const isImage = /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(path);
      if (!isImage) {
        console.log(`Skipping non-image file: ${path}`);
        continue;
      }

      const bucket = admin.storage().bucket();
      const file = bucket.file(path);
      
      const [exists] = await file.exists();
      if (!exists) {
        console.warn(`File not found in storage: ${path}`);
        continue;
      }

      // Try to get signed URL first (if credentials are available)
      if (canSignUrls()) {
        try {
          const [signedUrl] = await file.getSignedUrl({
            action: 'read',
            expires: Date.now() + 3600000, // 1 hour
          });
          imageUrl = signedUrl;
        } catch (signError: unknown) {
          // Only log if it's not a credential error
          const error = signError as Error;
          if (!error?.message?.includes('client_email') && 
              !error?.message?.includes('Cannot sign data')) {
            console.warn(`Could not generate signed URL for Pinterest image: ${signError}`);
          }
          // Fall through to try making file public
        }
      }
      
      // If we don't have a signed URL, try making the file public
      if (!imageUrl) {
        try {
          await file.makePublic();
          // Get public URL
          imageUrl = `https://storage.googleapis.com/${bucket.name}/${encodeURIComponent(path)}`;
          console.log('Made Pinterest image file public, using public URL');
        } catch (publicError: unknown) {
          // Check if it's a uniform bucket-level access error
          const errorMessage = publicError instanceof Error ? publicError.message : String(publicError);
          if (errorMessage.includes('uniform bucket-level access')) {
            console.warn('Cannot make Pinterest image file public (uniform bucket-level access enabled). Using original URL.');
            // Use original URL - it may work if the file has public read access or valid tokens
            imageUrl = mediaUrl;
          } else {
            console.error(`Could not make Pinterest image file public: ${publicError}`);
            // Last resort: use original URL (might work if token is valid)
            imageUrl = mediaUrl;
          }
        }
      }
      
      break; // Use first image
    } catch (error) {
      console.error(`Error processing media file ${mediaUrl}:`, error);
      continue;
    }
  }

  if (!imageUrl) {
    throw new Error('No image file found in post media. Pinterest requires an image to create a pin.');
  }

  console.log('Found image for Pinterest pin:', { imageUrl: imageUrl.substring(0, 100) + '...' });

  // Pinterest API v5 - Create Pin
  // Docs: https://developers.pinterest.com/docs/api/v5/#operation/pins/create
  // Note: The board_id must be stored with the account or extracted from account data
  // For now, we'll use the accountId as board_id (assuming it's a board ID)
  // In a future enhancement, users can specify board_id in post metadata or account settings
  
  // Extract board_id from account
  // Pinterest requires numeric board_id, not username
  // Check if account has a stored boardId (could be in accountId if it's numeric, or in metadata)
  let boardId: string | undefined;
  
  // Check if accountId is numeric (it might be a board ID)
  if (/^\d+$/.test(account.accountId)) {
    boardId = account.accountId;
    console.log('Using board ID from accountId:', boardId);
  } else {
    // Try to get from account metadata if it exists
    // Note: accountMetadata is not in the base SocialAccount type, but may be extended
    const accountWithMetadata = account as SocialAccount & { accountMetadata?: { boardId?: string } };
    boardId = accountWithMetadata.accountMetadata?.boardId;
    if (boardId) {
      console.log('Using board ID from accountMetadata:', boardId);
    }
  }
  
  // If no boardId stored, try to fetch user's boards
  if (!boardId) {
    try {
      const apiBaseUrl = getPinterestApiBaseUrl();
      console.log('Fetching Pinterest boards for account:', account.accountName, 'using API:', apiBaseUrl);
      const boardsResponse = await fetch(`${apiBaseUrl}/v5/boards`, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${account.accessToken}`,
          'Content-Type': 'application/json',
        },
      });

      if (!boardsResponse.ok) {
        const errorText = await boardsResponse.text();
        console.error(`Failed to fetch Pinterest boards (${boardsResponse.status}):`, errorText);
        throw new Error(`Pinterest boards API error (${boardsResponse.status}): ${errorText}`);
      }

      const boardsData = await boardsResponse.json();
      console.log('Pinterest boards response:', {
        hasItems: !!boardsData.items,
        itemsLength: boardsData.items?.length || 0,
        responseKeys: Object.keys(boardsData),
      });

      // Pinterest API v5 returns boards in different formats - check both items array and direct array
      // Also handle pagination - if there's a bookmark, try to fetch more boards
      let boards = boardsData.items || boardsData || [];
      const bookmark = boardsData.bookmark;
      
      // If we have a bookmark and no boards, try fetching the next page
      if (bookmark && (!Array.isArray(boards) || boards.length === 0)) {
        const apiBaseUrl = getPinterestApiBaseUrl();
        console.log('Fetching next page of Pinterest boards with bookmark...');
        const nextPageResponse = await fetch(`${apiBaseUrl}/v5/boards?bookmark=${encodeURIComponent(bookmark)}`, {
          method: 'GET',
          headers: {
            'Authorization': `Bearer ${account.accessToken}`,
            'Content-Type': 'application/json',
          },
        });
        
        if (nextPageResponse.ok) {
          const nextPageData = await nextPageResponse.json();
          boards = nextPageData.items || nextPageData || [];
          console.log(`Found ${boards.length} boards on next page`);
        }
      }
      
      if (Array.isArray(boards) && boards.length > 0) {
        // Use the first board's ID
        boardId = boards[0].id;
        console.log('Using first available Pinterest board:', boardId, 'from board:', boards[0].name || 'unnamed');
        
        // Store the board ID in the account document for future use
        try {
          const accountRef = adminDb.collection('social_accounts').doc(account.id);
          await accountRef.update({
            accountMetadata: {
              boardId: boardId,
            },
          });
          console.log('✓ Stored board ID in account metadata for future use');
        } catch (updateError) {
          console.warn('Could not store board ID in account metadata:', updateError);
          // Continue anyway - we have the board ID for this publish
        }
      } else {
        // No boards found - try to create a default board
        const apiBaseUrl = getPinterestApiBaseUrl();
        console.log('No boards found, attempting to create a default board using API:', apiBaseUrl);
        try {
          const createBoardResponse = await fetch(`${apiBaseUrl}/v5/boards`, {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${account.accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              name: 'My Pins',
              description: 'Default board for pins',
              privacy: 'PUBLIC',
            }),
          });

          if (createBoardResponse.ok) {
            const newBoardData = await createBoardResponse.json();
            boardId = newBoardData.id;
            console.log('✓ Created default Pinterest board:', boardId);
            
            // Store the board ID in the account document for future use
            try {
              const accountRef = adminDb.collection('social_accounts').doc(account.id);
              await accountRef.update({
                accountMetadata: {
                  boardId: boardId,
                },
              });
              console.log('✓ Stored newly created board ID in account metadata');
            } catch (updateError) {
              console.warn('Could not store board ID in account metadata:', updateError);
              // Continue anyway - we have the board ID for this publish
            }
          } else {
            const errorText = await createBoardResponse.text();
            console.error(`Failed to create Pinterest board (${createBoardResponse.status}):`, errorText);
            throw new Error(`Could not create Pinterest board: ${errorText}`);
          }
        } catch (createError) {
          console.error('Error creating Pinterest board:', createError);
          // Will throw error below if boardId is still missing
        }
      }
    } catch (error) {
      console.error('Error fetching Pinterest boards:', error);
      // Don't throw here - we'll throw below if boardId is still missing
    }
  }

  // If still no boardId, throw error with helpful message
  if (!boardId) {
    throw new Error('Pinterest board ID is required. Please create at least one board in your Pinterest account, or reconnect your Pinterest account to automatically create a default board.');
  }

  const pinData = {
    board_id: boardId,
    media_source: {
      source_type: 'image_url',
      url: imageUrl,
    },
    description: postText.substring(0, 500), // Pinterest description limit is 800 chars, but keeping shorter for safety
  };

  console.log('Publishing pin to Pinterest using API:', apiBaseUrl);
  const response = await fetch(`${apiBaseUrl}/v5/pins`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${account.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(pinData),
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error('Pinterest API error:', {
      status: response.status,
      statusText: response.statusText,
      error: errorText,
      accountName: account.accountName,
    });
    
    // Parse error JSON to check for specific error codes
    let errorJson: { code?: number; message?: string } | null = null;
    try {
      errorJson = JSON.parse(errorText);
    } catch {
      // Not JSON, will handle as text below
    }
    
    // Check for Pinterest error code 233 (image too small) - this is a validation error, not auth
    if (errorJson?.code === 233) {
      throw new Error(`Pinterest validation error: ${errorJson.message || 'Your image is too small. Please choose a larger image and try again.'}`);
    }
    
    if (response.status === 401 || response.status === 403) {
      const errorTextLower = errorText.toLowerCase();
      const isSandboxMode = apiBaseUrl.includes('sandbox');
      
      // Check for authentication failed - could be token mismatch (production token with sandbox API)
      if (response.status === 401 && isSandboxMode && account.refreshToken) {
        // Try refreshing token - this will get a sandbox token
        // But if refresh fails with token mismatch, we'll handle it below
        try {
          console.log('401 in sandbox mode - refreshing token to get sandbox-compatible token...');
          await refreshPinterestToken(account);
          // Retry the request with new sandbox token
          const retryResponse = await fetch(`${apiBaseUrl}/v5/pins`, {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${account.accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(pinData),
          });
          if (retryResponse.ok) {
            const retryData = await retryResponse.json();
            const retryPinId = retryData?.id || '';
            const retryPublishedUrl = retryPinId ? constructPlatformUrl('pinterest', retryPinId, account) : undefined;
            console.log(`✓ Successfully published to Pinterest board: ${account.accountName} (after token refresh), pin ID: ${retryPinId}`);
            return retryPinId ? { postId: retryPinId, publishedUrl: retryPublishedUrl } : undefined;
          }
          // If retry still fails, fall through to error handling below
        } catch (refreshError) {
          const refreshErrorMessage = refreshError instanceof Error ? refreshError.message : String(refreshError);
          // If refresh failed due to token mismatch, mark account and throw appropriate error
          if (refreshErrorMessage.includes('sandbox-compatible') || refreshErrorMessage.includes('authorization grant is invalid')) {
            // Account already marked as inactive in refreshPinterestToken, just throw the error
            throw refreshError;
          }
          console.error('Pinterest token refresh failed:', refreshError);
        }
      }
      
      // Check for expired token error - try refresh first
      if (errorTextLower.includes('token') && (errorTextLower.includes('expired') || errorTextLower.includes('invalid') || errorTextLower.includes('authentication failed'))) {
        // Try to refresh token before marking as needing reconnection
        if (account.refreshToken) {
          try {
            console.log('Pinterest token expired/invalid, attempting refresh...');
            await refreshPinterestToken(account);
            // Retry the request with new token
            const retryResponse = await fetch(`${apiBaseUrl}/v5/pins`, {
              method: 'POST',
              headers: {
                'Authorization': `Bearer ${account.accessToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify(pinData),
            });
            if (retryResponse.ok) {
              const retryData = await retryResponse.json();
              const retryPinId = retryData?.id || '';
              const retryPublishedUrl = retryPinId ? constructPlatformUrl('pinterest', retryPinId, account) : undefined;
              console.log(`✓ Successfully published to Pinterest board: ${account.accountName} (after token refresh), pin ID: ${retryPinId}`);
              return retryPinId ? { postId: retryPinId, publishedUrl: retryPublishedUrl } : undefined;
            }
          } catch (refreshError) {
            console.error('Pinterest token refresh failed:', refreshError);
          }
        }
        // If refresh failed or no refresh token, mark as needing reconnection
        const accountRef = adminDb.collection('social_accounts').doc(account.id);
        await accountRef.update({
          isActive: false,
          accessToken: admin.firestore.FieldValue.delete(),
          expiresAt: admin.firestore.FieldValue.delete(),
        });
        
        const errorMsg = isSandboxMode 
          ? 'Pinterest access token is not compatible with sandbox API. Please reconnect your Pinterest account in Settings > Social Connections to get a sandbox token.'
          : 'Pinterest access token has expired. Please reconnect your Pinterest account in Settings > Social Connections.';
        throw new Error(errorMsg);
      }
      throw new Error(`Pinterest API auth error (${response.status}): token may be expired or missing permissions. ${errorText}`);
    }
    throw new Error(`Pinterest API error (${response.status}): ${errorText}`);
  }

  const data = await response.json();
  const pinId = data?.id || '';
  const publishedUrl = pinId ? constructPlatformUrl('pinterest', pinId, account) : undefined;
  
  console.log(`✓ Successfully published to Pinterest board: ${account.accountName}, pin ID: ${pinId}`);
  
  return pinId ? { postId: pinId, publishedUrl } : undefined;
}


