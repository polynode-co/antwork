import type { SocialAccount } from '@/types/database';
import { LINKEDIN_API_VERSION } from '@/lib/platforms/linkedin/api-version';
import { ensureValidToken } from '../common/token-utils';
import { refreshLinkedInToken } from './token';

/**
 * Delete a LinkedIn post via the current Posts REST API.
 * Works for both legacy UGC Posts URNs (urn:li:share:*, urn:li:ugcPost:*) and
 * newer Posts API URNs — LinkedIn unified them under /rest/posts/{urn}.
 */
export async function deleteFromLinkedIn(
  account: SocialAccount,
  platformPostId: string
): Promise<void> {
  try {
    await ensureValidToken(account, 'linkedin', refreshLinkedInToken);
  } catch (error) {
    // error-reporting: log-only — the 401 handler on the call below performs the
    // real refresh and marks the account for reconnection
    console.warn('LinkedIn token refresh failed, attempting delete with current token:', error);
  }

  if (!account.accessToken) {
    throw new Error(`No LinkedIn access token for account: ${account.accountName}`);
  }

  const urn = platformPostId.startsWith('urn:li:') ? platformPostId : `urn:li:share:${platformPostId}`;
  const encodedUrn = encodeURIComponent(urn);

  const callDelete = (endpoint: 'rest' | 'v2'): Promise<Response> => {
    const url =
      endpoint === 'rest'
        ? `https://api.linkedin.com/rest/posts/${encodedUrn}`
        : `https://api.linkedin.com/v2/ugcPosts/${encodedUrn}`;
    const headers: Record<string, string> = {
      Authorization: `Bearer ${account.accessToken}`,
      'X-Restli-Protocol-Version': '2.0.0',
    };
    if (endpoint === 'rest') headers['LinkedIn-Version'] = LINKEDIN_API_VERSION;
    return fetch(url, { method: 'DELETE', headers });
  };

  let response = await callDelete('rest');
  let endpointUsed: 'rest' | 'v2' = 'rest';

  // If the newer Posts API returns 404 for a URN that was created via the legacy
  // UGC Posts API, retry against /v2/ugcPosts. Don't fall back on auth errors —
  // those indicate a scope/token problem, not URN addressing.
  if (response.status === 404) {
    console.log(`LinkedIn /rest/posts DELETE returned 404 for ${urn}, retrying /v2/ugcPosts`);
    response = await callDelete('v2');
    endpointUsed = 'v2';
  }

  if (response.ok || response.status === 204) {
    console.log(`✓ Deleted LinkedIn post ${urn} via /${endpointUsed}`);
    return;
  }

  if (response.status === 404) {
    // Post genuinely gone on both endpoints — treat as success.
    console.log(`LinkedIn post ${urn} already removed (404 on both /rest/posts and /v2/ugcPosts)`);
    return;
  }

  // error-reporting: log-only — reads the error body only so it can go in
  // the message below; an unreadable body degrades that message, nothing more.
  const errorText = await response.text().catch(() => '');
  console.error('LinkedIn delete failed via /%s (%s) for %s:', endpointUsed, response.status, urn, errorText || response.statusText);
  throw new Error(`LinkedIn delete failed (${response.status}): ${errorText || response.statusText}`);
}
