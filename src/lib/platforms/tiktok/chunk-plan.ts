/**
 * How a FILE_UPLOAD video is split for TikTok's Content Posting API.
 *
 * Rules, from https://developers.tiktok.com/doc/content-posting-api-media-transfer-guide
 * (checked 2026-10-19):
 * - "Each chunk must be at least 5 MB but no greater than 64 MB", except the
 *   final chunk, which absorbs the trailing bytes and "can be greater than
 *   `chunk_size` (up to 128 MB)".
 * - "Videos with a total size less than 5 MB must be uploaded as a whole"
 *   (chunk_size == video_size, one chunk).
 * - "Videos with a total size greater than 64 MB must be uploaded in multiple
 *   chunks."
 * - total_chunk_count = floor(video_size / chunk_size); 1 to 1000 chunks.
 * - Each PUT carries `Content-Range: bytes {FIRST_BYTE}-{LAST_BYTE}/{TOTAL}`,
 *   chunks in order.
 *
 * We used to send every video as one chunk, so anything over 64 MB was refused
 * at init with `invalid_params: The chunk size is invalid`.
 */

const MB = 1024 * 1024;

export const TIKTOK_MIN_CHUNK_BYTES = 5 * MB;
export const TIKTOK_MAX_CHUNK_BYTES = 64 * MB;
export const TIKTOK_MAX_FINAL_CHUNK_BYTES = 128 * MB;
export const TIKTOK_MAX_CHUNKS = 1000;
export const TIKTOK_MAX_VIDEO_BYTES = 4 * 1024 * MB;

/** Chunk size used once a video is too big for a single chunk. */
export const TIKTOK_CHUNK_BYTES = 10 * MB;

export interface TikTokChunk {
  /** First byte, inclusive. */
  start: number;
  /** Last byte, inclusive (as Content-Range expects). */
  end: number;
  /** Bytes in this chunk (end - start + 1), for Content-Length. */
  length: number;
  /** `bytes {start}-{end}/{videoSize}` */
  contentRange: string;
}

export interface TikTokChunkPlan {
  videoSize: number;
  chunkSize: number;
  totalChunkCount: number;
  chunks: TikTokChunk[];
}

export function planTikTokChunks(videoSize: number): TikTokChunkPlan {
  if (!Number.isInteger(videoSize) || videoSize <= 0) {
    throw new Error(`TikTok upload needs a non-empty video (got ${videoSize} bytes).`);
  }
  if (videoSize > TIKTOK_MAX_VIDEO_BYTES) {
    throw new Error('TikTok accepts videos up to 4 GB.');
  }

  // Up to 64 MB the whole file is one chunk: required below 5 MB, allowed up
  // to the 64 MB chunk cap.
  const chunkSize = videoSize <= TIKTOK_MAX_CHUNK_BYTES ? videoSize : TIKTOK_CHUNK_BYTES;
  const totalChunkCount = Math.floor(videoSize / chunkSize);

  const chunks: TikTokChunk[] = [];
  for (let i = 0; i < totalChunkCount; i++) {
    const start = i * chunkSize;
    // The last chunk takes the remainder instead of a separate short chunk.
    const end = i === totalChunkCount - 1 ? videoSize - 1 : start + chunkSize - 1;
    chunks.push({
      start,
      end,
      length: end - start + 1,
      contentRange: `bytes ${start}-${end}/${videoSize}`,
    });
  }

  return { videoSize, chunkSize, totalChunkCount, chunks };
}
