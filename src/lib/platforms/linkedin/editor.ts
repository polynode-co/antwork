import type { SocialAccount, UserTag } from '@/types/database';
import { LINKEDIN_API_VERSION } from '@/lib/platforms/linkedin/api-version';
import { ensureValidToken } from '../common/token-utils';
import { refreshLinkedInToken } from './token';
import { toLittleTextCommentary } from './mentions';

/**
 * Change a live post's text: `POST /rest/posts/{urn}` with
 * `X-RestLi-Method: PARTIAL_UPDATE` and `{patch: {$set: {commentary}}}`, the
 * one field the Posts API lets an author change. Works for `urn:li:share:*`
 * and `urn:li:ugcPost:*` alike, and needs only the write scope the post was
 * published with (w_member_social / w_organization_social). 204 on success.
 * https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api#update-posts
 */
export async function editOnLinkedIn(
  account: SocialAccount,
  platformPostId: string,
  text: string,
  userTags?: readonly UserTag[],
): Promise<void> {
  try {
    await ensureValidToken(account, 'linkedin', refreshLinkedInToken);
  } catch (error) {
    // error-reporting: log-only — the call below answers LinkedIn's own 401 if the token is really dead
    console.warn('LinkedIn token refresh failed, attempting the edit with the current token:', error);
  }
  if (!account.accessToken) throw new Error(`No LinkedIn access token for account: ${account.accountName} (401)`);

  const urn = platformPostId.startsWith('urn:li:') ? platformPostId : `urn:li:share:${platformPostId}`;
  const response = await fetch(`https://api.linkedin.com/rest/posts/${encodeURIComponent(urn)}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${account.accessToken}`,
      'Content-Type': 'application/json',
      'LinkedIn-Version': LINKEDIN_API_VERSION,
      'X-Restli-Protocol-Version': '2.0.0',
      'X-RestLi-Method': 'PARTIAL_UPDATE',
    },
    body: JSON.stringify({ patch: { $set: { commentary: toLittleTextCommentary(text, userTags) } } }),
  });
  if (response.ok) return;
  // error-reporting: log-only — read only for the message below
  const detail = await response.text().catch(() => '');
  throw new Error(`LinkedIn edit failed (${response.status}): ${detail || response.statusText}`);
}
