/**
 * What the media store actually accepts, per kind.
 *
 * These mirror `_MAX_BYTES_IMAGE` / `_MAX_BYTES_VIDEO_PDF` in
 * `agent-service/app/storage/firebase_storage.py`, which is where uploads are
 * really refused — `upload_size_cap_for_mime` gates both the signed-URL flow
 * and `upload_media_inline`. Keep the two in step; there is no generator
 * between them, so a change here needs the same change there.
 *
 * They exist because the same limit was written down four different ways and
 * only one of them was enforced anywhere a user could hit it:
 *
 *   - the docs said 25 MB per file, a number nothing has ever enforced
 *   - the media page refused any video over 10 MB, client-side
 *   - the agent-service accepted video up to 100 MB for the same workspace
 *   - `/api/media/upload-url` allowed 1 GB for anything that is not a logo
 *
 * A user reported it on 2026-08-30: a 24.1 MB MP4, inside the documented
 * limit and far inside what the backend accepts, refused by the browser with
 * "10 MB". He was trying to attach a YouTube video, where 10 MB is not a
 * realistic ceiling for anything.
 *
 * The image cap is deliberately lower than video: images are re-encoded at
 * publish time (`image-processor.ts`) and every platform's own image limit is
 * well under 10 MB anyway, so a larger one would only buy a slower failure.
 */

/** Images: png, jpeg, gif, webp, avif. */
export const MAX_IMAGE_UPLOAD_BYTES = 10 * 1024 * 1024

/** Video (mp4, mov, webm) and PDF. */
export const MAX_VIDEO_PDF_UPLOAD_BYTES = 100 * 1024 * 1024

/**
 * The cap for a file, by what the browser reports it to be.
 *
 * Takes the same view as the Python: anything that is not an image is held to
 * the larger cap, so an `application/pdf` and a `video/mp4` agree.
 */
export function uploadCapForFile(file: { type: string; name: string }): number {
  const isImage = file.type.startsWith('image/')
  return isImage ? MAX_IMAGE_UPLOAD_BYTES : MAX_VIDEO_PDF_UPLOAD_BYTES
}

/** `104857600` → `100 MB`. For limit copy and refusal messages. */
export function formatUploadCap(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))} MB`
}
