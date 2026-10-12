import type { SocialAccount } from '@/types/database';

/**
 * Comment on a Page's own post, as the Page.
 *
 * `POST /{object-id}/comments` with the Page access token. The object can be a
 * feed post id (`{pageId}_{postId}`, what `/feed` returns) or a video id (what
 * `/videos` returns for a video post): both nodes have a `comments` edge.
 *
 */
export async function commentOnFacebook(
  account: SocialAccount,
  objectId: string,
  text: string,
): Promise<{ commentId?: string }> {
  if (!account.accessToken) {
    throw new Error(`No Facebook access token for account: ${account.accountName}`);
  }

  const response = await fetch(
    `https://graph.facebook.com/v21.0/${encodeURIComponent(objectId)}/comments`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: text, access_token: account.accessToken }),
    },
  );

  if (!response.ok) {
    // error-reporting: log-only — reads the error body only for the message
    // below; an unreadable body degrades that message, nothing more.
    const errorText = await response.text().catch(() => '');
    // Meta reports a missing permission as a 400 OAuthException with code 10
    // or 200..299, not always as a 403. Normalise it so callers see one shape.
    let code: number | undefined;
    try {
      code = JSON.parse(errorText)?.error?.code;
    } catch {
      // error-reporting: log-only — a non-JSON body just means no code
    }
    const permission = code === 10 || (typeof code === 'number' && code >= 200 && code < 300);
    const status = permission ? 403 : response.status;
    throw new Error(`Facebook comment failed (${status}): ${errorText || response.statusText}`);
  }

  const data = (await response.json().catch(() => {
    // error-reporting: log-only — the comment is posted; a missing id only
    // means we cannot record which one.
    return {};
  })) as { id?: string };
  return { commentId: data.id };
}
