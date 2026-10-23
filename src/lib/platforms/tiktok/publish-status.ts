import type { SocialAccount } from '@/types/database';
import { refreshTikTokToken } from './token';
import { parseTikTokPublishStatus, parseTikTokStatusJson, type TikTokPublishStatus } from './post-url';

/**
 * Get Post Status, server side. Why it matters, and what TikTok returns:
 * see post-url.ts and
 * https://developers.tiktok.com/doc/content-posting-api-reference-get-video-status
 */
const STATUS_URL = 'https://open.tiktokapis.com/v2/post/publish/status/fetch/';

async function postStatus(accessToken: string, publishId: string): Promise<Response> {
  return fetch(STATUS_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json; charset=UTF-8',
    },
    body: JSON.stringify({ publish_id: publishId }),
  });
}

/** One status/fetch call, refreshing the token once on a 401. */
export async function fetchTikTokPublishStatus(
  account: SocialAccount,
  publishId: string,
): Promise<TikTokPublishStatus> {
  // TikTok's `expiresAt` is the one-year refresh token's, so a pre-check
  // against it says nothing; a 401 below is the signal to refresh.
  const token = account.accessToken;
  if (!token) throw new Error(`No TikTok access token found for account: ${account.accountName}`);

  let response = await postStatus(token, publishId);
  if (response.status === 401 && account.refreshToken) {
    response = await postStatus(await refreshTikTokToken(account), publishId);
  }
  if (!response.ok) {
    throw new Error(`TikTok status/fetch error (${response.status}): ${await response.text()}`);
  }
  return parseTikTokPublishStatus(parseTikTokStatusJson(await response.text()));
}
