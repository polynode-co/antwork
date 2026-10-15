import rules from '@/lib/platforms/common/platform-rules.json'

/**
 * What the media store actually accepts, per kind.
 *
 * The numbers live in `platform-rules.json` (`uploadLimits`), which
 * `scripts/generate-platform-rules.mjs` mirrors into the agent-service. There
 * `_MAX_BYTES_IMAGE` / `_MAX_BYTES_VIDEO_PDF` in
 * `agent-service/app/storage/firebase_storage.py` read the same values, which
 * is where uploads are really refused, and the post card reads
 * `apps/_shared/upload-limits.ts`. Edit the JSON and run
 * `npm run platform-rules`; there is nothing to keep in step by hand.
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
 * realistic ceiling for anything. The video cap has since been raised again,
 * for the same reason one step further out — see it below.
 *
 * The image cap is deliberately lower than video: images are re-encoded at
 * publish time (`image-processor.ts`) and every platform's own image limit is
 * well under 10 MB anyway, so a larger one would only buy a slower failure.
 */

/** Images: png, jpeg, gif, webp, avif. */
export const MAX_IMAGE_UPLOAD_BYTES: number = rules.uploadLimits.imageBytes

/**
 * Video (mp4, mov, webm) and PDF.
 *
 * Raised from 100 MB when YouTube stopped being Shorts-only. 100 MB is roughly
 * a ten-minute 1080p export, which is a ceiling nobody publishing long-form
 * would accept.
 *
 * 1 GB rather than YouTube's own 256 GB because the constraint is ours, not
 * theirs: the publish route runs inside a Cloud Run request with a 300-second
 * timeout (`terraform/app/run.tf`), and a file that cannot finish inside it
 * would be killed and retried from the start of a fresh upload session. 1 GB
 * covers a half-hour 1080p video with room to spare and finishes comfortably
 * inside the budget. Going higher is a Terraform change first, not a change
 * here.
 */
export const MAX_VIDEO_PDF_UPLOAD_BYTES: number = rules.uploadLimits.videoPdfBytes

/** A file the MCP post card sends inline (base64 through a tool call). */
export const MAX_INLINE_UPLOAD_BYTES: number = rules.uploadLimits.inlineBytes

/** A file the server fetches from a link (`upload_media`). */
export const MAX_URL_FETCH_UPLOAD_BYTES: number = rules.uploadLimits.urlFetchBytes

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

/**
 * `10485760` → `10 MB`, `1073741824` → `1 GB`. For limit copy and refusals.
 *
 * The GB branch exists because the video cap crossed 1024 MB, and "your file
 * exceeds the 1024 MB limit" is a sentence that makes a reader stop and
 * convert.
 */
export function formatUploadCap(bytes: number): string {
  const mb = bytes / (1024 * 1024)
  if (mb >= 1024) {
    const gb = mb / 1024
    return `${Number.isInteger(gb) ? gb : gb.toFixed(1)} GB`
  }
  return `${Math.round(mb)} MB`
}
