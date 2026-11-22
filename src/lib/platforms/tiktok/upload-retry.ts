/**
 * TikTok's upload URL (from `post/publish/video/init`) is single-use and
 * short-lived. When it has expired or was already used, the chunk PUT answers
 * 404 with an empty body, and the publish used to fail with the raw text
 * "TikTok video upload failed (404): null" (2026-11-22, #3209).
 *
 * A fresh init hands out a new URL, so a 404 is retried once from the first
 * chunk. Any other status, or a second 404, fails the publish; the parser
 * turns the 404 message into a "publish it again" advice.
 */

export interface TikTokUploadTarget {
  uploadUrl: string;
  publishId: string;
}

export type TikTokChunkUploadResult =
  | { ok: true; response: Response }
  | { ok: false; status: number; errorText: string };

export async function uploadWithFreshUrlOn404(
  init: () => Promise<TikTokUploadTarget>,
  upload: (uploadUrl: string) => Promise<TikTokChunkUploadResult>,
): Promise<TikTokUploadTarget & { response: Response }> {
  let target = await init();
  let result = await upload(target.uploadUrl);

  if (!result.ok && result.status === 404) {
    console.warn('TikTok upload URL answered 404; retrying once with a fresh upload init', {
      publishId: target.publishId,
    });
    target = await init();
    result = await upload(target.uploadUrl);
  }

  if (!result.ok) {
    const body = result.errorText && result.errorText !== 'null' ? result.errorText : 'no response body';
    throw new Error(`TikTok video upload failed (${result.status}): ${body}`);
  }
  return { ...target, response: result.response };
}
