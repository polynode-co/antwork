import type { SocialAccount } from '@/types/database';

export async function deleteFromFacebook(
  account: SocialAccount,
  platformPostId: string
): Promise<void> {
  if (!account.accessToken) {
    throw new Error(`No Facebook access token found for account: ${account.accountName}`);
  }

  // Facebook page post IDs come back as "{pageId}_{postId}" — the full string works against the Graph API.
  const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(platformPostId)}?access_token=${encodeURIComponent(account.accessToken)}`;

  const response = await fetch(url, { method: 'DELETE' });

  if (response.status === 404) {
    console.log(`Facebook post ${platformPostId} already removed (404)`);
    return;
  }

  if (!response.ok) {
    // error-reporting: log-only — reads the error body only so it can go in
    // the message below; an unreadable body degrades that message, nothing more.
    const errorText = await response.text().catch(() => '');
    throw new Error(`Facebook delete failed (${response.status}): ${errorText || response.statusText}`);
  }

  // error-reporting: log-only — the body of a non-OK response may not be JSON; the
  // empty object feeds the message fallback below
  const data = await response.json().catch(() => ({}));
  if (data && data.success === false) {
    throw new Error(`Facebook delete returned success=false for post ${platformPostId}`);
  }
}
