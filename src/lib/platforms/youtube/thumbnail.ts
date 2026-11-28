import { ssrfSafeFetch } from '@/lib/ssrf-safe-fetch';

/** YouTube's limit for a custom thumbnail. */
export const THUMBNAIL_MAX_BYTES = 2 * 1024 * 1024;

const TYPES: Record<string, string> = { 'image/jpeg': 'image/jpeg', 'image/jpg': 'image/jpeg', 'image/png': 'image/png' };

export type ThumbnailOutcome = { ok: true } | { ok: false; reason: string };

export type ThumbnailImage = { ok: true; body: Buffer; contentType: string } | { ok: false; reason: string };

/**
 * Fetch a thumbnail image and check it against the rules Antwork holds every
 * custom thumbnail to, at upload and on a published video alike: a JPEG or
 * PNG, at most 2 MB. Never throws; `reason` is a lower-case clause.
 */
export async function readThumbnailImage(
  imageUrl: string,
  fetchImage: typeof ssrfSafeFetch = ssrfSafeFetch,
): Promise<ThumbnailImage> {
  try {
    const image = await fetchImage(imageUrl, { maxBytes: THUMBNAIL_MAX_BYTES + 1, timeoutMs: 15_000 });
    if (!image.ok) return { ok: false, reason: `the image link answered HTTP ${image.status}` };
    if (image.body.length > THUMBNAIL_MAX_BYTES) return { ok: false, reason: 'the image is over YouTube\'s 2 MB thumbnail limit' };
    const declared = (image.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const contentType = TYPES[declared] ?? sniff(image.body);
    if (!contentType) return { ok: false, reason: 'the thumbnail must be a JPEG or PNG image' };
    return { ok: true, body: image.body, contentType };
  } catch (error) {
    // error-reporting: log-only — an unreachable or oversized link is the caller's refusal, with this reason.
    return { ok: false, reason: error instanceof Error ? error.message : 'the image could not be fetched' };
  }
}

/**
 * Set an uploaded video's custom thumbnail (`thumbnails.set`), from an image
 * URL (the workspace library, or any public https link). Never throws: the
 * video is already published, so a thumbnail that cannot be set leaves the
 * auto thumbnail and the post stands. The reason is logged for the post.
 *
 * YouTube allows custom thumbnails only on channels that verified a phone
 * number, which answers 403 here.
 */
export async function setYouTubeThumbnail(input: {
  videoId: string;
  accessToken: string;
  imageUrl: string;
  fetchImpl?: typeof fetch;
  fetchImage?: typeof ssrfSafeFetch;
}): Promise<ThumbnailOutcome> {
  const fetchImpl = input.fetchImpl ?? fetch;
  try {
    const image = await readThumbnailImage(input.imageUrl, input.fetchImage);
    if (!image.ok) return image;
    const contentType = image.contentType;

    const res = await fetchImpl(
      `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(input.videoId)}&uploadType=media`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${input.accessToken}`, 'Content-Type': contentType },
        body: new Uint8Array(image.body),
      },
    );
    if (res.ok) return { ok: true };
    // error-reporting: log-only — an unreadable error body only shortens the logged reason.
    const text = (await res.text().catch(() => '')).slice(0, 300);
    return {
      ok: false,
      reason:
        res.status === 403
          ? `YouTube refused the custom thumbnail (403): custom thumbnails need a channel with a verified phone number. ${text}`
          : `YouTube refused the custom thumbnail (HTTP ${res.status}). ${text}`,
    };
  } catch (error) {
    // error-reporting: log-only — the video is published; the caller logs the reason.
    return { ok: false, reason: error instanceof Error ? error.message : 'the image could not be fetched' };
  }
}

function sniff(body: Buffer): string | null {
  if (body.length >= 3 && body[0] === 0xff && body[1] === 0xd8 && body[2] === 0xff) return 'image/jpeg';
  if (body.length >= 8 && body.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  return null;
}
