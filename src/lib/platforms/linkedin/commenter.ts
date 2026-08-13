import type { SocialAccount } from '@/types/database';
import { ensureValidToken } from '../common/token-utils';
import { refreshLinkedInToken } from './token';

/**
 * Create a comment on a LinkedIn post via the Social Actions API.
 *
 * Works for the member's own posts and org-page posts, and — given a known
 * post URN — any post the member is allowed to comment on. Nested replies are
 * supported via `parentCommentUrn`.
 *
 * Requires the account's token to carry the comment scope:
 *   - `w_member_social_feed` for a person actor
 *   - `w_organization_social_feed` for an organization actor
 * A 403 here usually means the account connected before those scopes were
 * requested and needs to reconnect.
 *
 * @returns the created comment's URN (when LinkedIn returns a body) and the
 *          raw comment id from the `x-restli-id` response header.
 */
export async function commentOnLinkedIn(
  account: SocialAccount,
  objectUrn: string,
  text: string,
  options?: { parentCommentUrn?: string }
): Promise<{ commentUrn?: string; commentId?: string }> {
  try {
    await ensureValidToken(account, 'linkedin', refreshLinkedInToken);
  } catch (error) {
    // error-reporting: log-only — the 401 handler on the call below performs the
    // real refresh and marks the account for reconnection
    console.warn('LinkedIn token refresh failed, attempting comment with current token:', error);
  }

  if (!account.accessToken) {
    throw new Error(`No LinkedIn access token for account: ${account.accountName}`);
  }

  // Build the actor URN from the account (person vs organization). Mirrors the
  // author resolution in publisher.ts so already-URN accountIds pass through.
  const accountIdStr = String(account.accountId);
  let actor: string;
  if (accountIdStr.startsWith('urn:li:')) {
    actor = accountIdStr;
  } else {
    actor = account.accountType === 'organization'
      ? `urn:li:organization:${accountIdStr}`
      : `urn:li:person:${accountIdStr}`;
  }

  // The target post URN goes in both the request URL and the `object` field.
  const objectUrnNormalized = objectUrn.startsWith('urn:li:') ? objectUrn : `urn:li:share:${objectUrn}`;
  const encodedUrn = encodeURIComponent(objectUrnNormalized);

  const body: Record<string, unknown> = {
    actor,
    object: objectUrnNormalized,
    message: { text },
  };
  if (options?.parentCommentUrn) {
    body.parentComment = options.parentCommentUrn;
  }

  const postComment = (): Promise<Response> =>
    fetch(`https://api.linkedin.com/rest/socialActions/${encodedUrn}/comments`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${account.accessToken}`,
        'Content-Type': 'application/json',
        'X-Restli-Protocol-Version': '2.0.0',
        'LinkedIn-Version': '202601',
      },
      body: JSON.stringify(body),
    });

  let response = await postComment();

  // One refresh-and-retry on auth failure, matching publisher/deleter behavior.
  if (!response.ok && (response.status === 401 || response.status === 403) && account.refreshToken) {
    const errorText = await response.clone().text();
    const lower = errorText.toLowerCase();
    if (lower.includes('token') && (lower.includes('expired') || lower.includes('invalid'))) {
      try {
        await refreshLinkedInToken(account);
        response = await postComment();
      } catch (refreshError) {
        // error-reporting: log-only — the 401 handler on the call below performs
        // the real refresh and marks the account for reconnection
        console.error('LinkedIn token refresh failed on comment:', refreshError);
      }
    }
  }

  if (!response.ok) {
    // error-reporting: log-only — reads the error body only so it can go in
    // the message below; an unreadable body degrades that message, nothing more.
    const errorText = await response.text().catch(() => '');
    // 403 with a valid token = missing comment scope. Don't deactivate the
    // account (publishing still works); tell the caller to reconnect for scope.
    if (response.status === 403) {
      console.error(`LinkedIn comment forbidden for ${account.accountName} (likely missing *_social_feed scope):`, errorText);
      throw new Error(
        'LinkedIn comment failed (403). This account needs to reconnect to grant comment permission ' +
        '(w_member_social_feed for personal, w_organization_social_feed for org pages).'
      );
    }
    console.error(`LinkedIn comment failed (${response.status}) on ${objectUrnNormalized}:`, errorText);
    throw new Error(`LinkedIn comment failed (${response.status}): ${errorText || response.statusText}`);
  }

  const commentId = response.headers.get('x-restli-id') || undefined;
  let commentUrn: string | undefined;
  try {
    const data = await response.json();
    commentUrn = data?.commentUrn || undefined;
  } catch {
    // error-reporting: log-only — the header already carries what the caller
    // needs
    // Body may be empty — the x-restli-id header is enough to act on the comment.
  }

  console.log(`✓ Commented on LinkedIn ${objectUrnNormalized}`, { commentId, commentUrn });
  return { commentUrn, commentId };
}
