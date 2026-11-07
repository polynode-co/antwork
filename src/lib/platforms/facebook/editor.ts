import type { SocialAccount } from '@/types/database';

/**
 * Change a live Page post's text with the Page token it was published with
 * (pages_manage_posts):
 *
 * - a feed post (text or photos), id `{pageId}_{postId}`: `POST /{post-id}` with `message`;
 * - a video, published through `/videos`, id the bare video id: `POST /{video-id}` with `description`.
 *
 * https://developers.facebook.com/docs/graph-api/reference/page-post/#updating
 * https://developers.facebook.com/docs/graph-api/reference/video/#updating
 */
export async function editOnFacebook(account: SocialAccount, platformPostId: string, text: string): Promise<void> {
  if (!account.accessToken) throw new Error(`No Facebook access token found for account: ${account.accountName} (401)`);
  const field = platformPostId.includes('_') ? 'message' : 'description';
  const body = new URLSearchParams({ [field]: text, access_token: account.accessToken });
  const response = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(platformPostId)}`, {
    method: 'POST',
    body,
  });
  if (!response.ok) {
    // error-reporting: log-only — read only for the message below
    const detail = await response.text().catch(() => '');
    throw new Error(`Facebook edit failed (${response.status}): ${detail || response.statusText}`);
  }
  // error-reporting: log-only — an unparseable success body is still a 2xx
  const data = (await response.json().catch(() => ({}))) as { success?: boolean };
  if (data.success === false) throw new Error(`Facebook edit returned success=false for post ${platformPostId}`);
}
