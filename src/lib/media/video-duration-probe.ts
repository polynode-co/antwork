/**
 * Read a video's length in the browser, before it is uploaded.
 *
 * The publishers already refuse an over-length video, but they do it from
 * inside the Cloud Task: the post is written, scheduled, dispatched, the bytes
 * are downloaded, and only then does the length get measured. The user is long
 * gone. In prd on 2026-08-30 that arrived as a failed post reading "This video
 * is 4:23 long and YouTube Shorts accepts up to 3:00" — a correct message
 * delivered to nobody.
 *
 * The browser can answer the same question at the moment the file is picked,
 * for free, using the platform's own demuxer rather than our `mvhd` parser. So
 * this covers containers `readVideoDurationSeconds` does not read (WebM), and
 * the two agree on the ones they share.
 *
 * Returns null on anything it cannot decode, which callers must treat as "do
 * not block" — same contract as every other duration reader here. A browser
 * that cannot play the file is not evidence the platform will reject it.
 */

/** How long to wait for metadata before giving up and letting the upload through. */
const METADATA_TIMEOUT_MS = 10_000;

export function readVideoDurationFromFile(file: File): Promise<number | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(null);
  }
  if (!file.type.startsWith('video/')) return Promise.resolve(null);

  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    let settled = false;

    const finish = (seconds: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.onloadedmetadata = null;
      video.onerror = null;
      // Detach the source before revoking, or Safari keeps the blob alive.
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(objectUrl);
      resolve(seconds);
    };

    // A file the browser starts decoding and never finishes must not hang the
    // picker. Ten seconds is far past `loadedmetadata` for a local file.
    const timer = setTimeout(() => finish(null), METADATA_TIMEOUT_MS);

    video.onloadedmetadata = () => {
      const { duration } = video;
      // Infinity is a live/unseekable stream; NaN and 0 are "not known yet".
      finish(Number.isFinite(duration) && duration > 0 ? duration : null);
    };
    video.onerror = () => finish(null);

    video.preload = 'metadata';
    video.muted = true;
    video.src = objectUrl;
  });
}

/**
 * The duration to persist for an upload, preferring one already measured.
 *
 * The compose picker reads the length when the file is picked, so by the time
 * the upload runs the number is usually in hand; re-decoding it would be a
 * second pass over the same bytes. The fallback matters for the surfaces that
 * never went through the picker (the media library page, a paste).
 *
 * Returns undefined rather than null for "nothing to record", so the value can
 * be spread straight into a JSON body and simply be absent.
 */
export async function resolveVideoDurationForUpload(
  file: File,
  known?: number | null
): Promise<number | undefined> {
  if (typeof known === 'number' && Number.isFinite(known) && known > 0) return known;
  if (!file.type.startsWith('video/')) return undefined;
  const measured = await readVideoDurationFromFile(file);
  return measured ?? undefined;
}
