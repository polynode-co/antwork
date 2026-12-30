/**
 * A resumable upload that is actually resumable.
 *
 * The publisher asked YouTube for `uploadType=resumable` from the first day
 * and then never used any of it: it downloaded the whole video into a Buffer,
 * copied that Buffer into an ArrayBuffer to hand to `fetch`, and PUT the lot in
 * one request. Two full copies of the file in the heap of an instance that is
 * also serving the app, and a dropped connection at 95% threw
 * all of it away.
 *
 * That survived only because the media library refuses anything over 100 MB.
 * It is the reason long-form video could not be supported at all.
 *
 * Here the file is read from GCS one chunk at a time and each chunk is PUT with
 * a `Content-Range`, so peak memory is one chunk regardless of the file, and an
 * interrupted upload asks the session how far it got and carries on instead of
 * starting over.
 *
 * Every request goes over HTTP/1.1 (`http1Fetch`): on Node 26's HTTP/2
 * `fetch`, parallel uploads shared one connection that Google reset with
 * `NGHTTP2_ENHANCE_YOUR_CALM` (#3461).
 *
 * Protocol: https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol
 */

import { http1Fetch, type Http1RequestInit } from '../common/http1-fetch';
import { googleErrorSummary } from '../common/google-error';

/** The transport, injectable so tests can answer for YouTube. */
export type UploadSend = (url: string, init: Http1RequestInit) => Promise<Response>;

/**
 * Google requires every chunk except the last to be a multiple of 256 KiB.
 * 8 MiB is 32 of them: large enough that a 2 GB upload is ~250 requests rather
 * than thousands, small enough that a retry re-sends very little and peak
 * memory stays far under the instance's budget.
 */
export const CHUNK_BYTES = 8 * 1024 * 1024;

/** Per-chunk network attempts before the upload is abandoned. */
const MAX_CHUNK_ATTEMPTS = 4;

/**
 * The bytes, addressed by range rather than handed over all at once.
 *
 * An interface rather than a `File` so the chunking logic can be tested
 * without a storage bucket — the GCS implementation is `gcsRangeSource`.
 */
export interface RangeSource {
  readonly size: number;
  /** Inclusive on both ends, like an HTTP range and like GCS's own API. */
  readRange(start: number, end: number): Promise<Buffer>;
}

/** Minimal shape of the `@google-cloud/storage` File we depend on. */
interface ReadableFile {
  createReadStream(options: { start: number; end: number }): NodeJS.ReadableStream;
}

export function gcsRangeSource(file: ReadableFile, size: number): RangeSource {
  return {
    size,
    readRange(start, end) {
      return new Promise<Buffer>((resolve, reject) => {
        const parts: Buffer[] = [];
        file
          .createReadStream({ start, end })
          .on('data', (part: Buffer | string) =>
            parts.push(typeof part === 'string' ? Buffer.from(part) : part)
          )
          .on('error', reject)
          .on('end', () => resolve(Buffer.concat(parts)));
      });
    },
  };
}

/**
 * A refusal from YouTube that no retry can fix — a 4xx that is not 408/429.
 *
 * Separated from a transport failure so the publisher can let the route's
 * classifier see the real status code and body instead of a generic message.
 * The message is Google's body summarised with the refused field first
 * (`googleErrorSummary`), read from the whole body; `body` keeps its start.
 */
export class ResumableUploadError extends Error {
  readonly body: string;

  constructor(
    readonly status: number,
    fullBody: string,
    /** YouTube refused bytes it was sent, so this upload made no video. False for a refused question about it. */
    readonly refusedBytes = false,
  ) {
    super(`YouTube API error (${status}): ${googleErrorSummary(fullBody)}`);
    this.name = 'ResumableUploadError';
    this.body = fullBody.slice(0, 500);
  }
}

const isRetryableStatus = (status: number) =>
  status === 408 || status === 429 || status >= 500;

/**
 * Ask the session how many bytes it already holds.
 *
 * Returns the next byte offset to send, or the finished video when the server
 * says the upload is already complete — which happens when a response was lost
 * in transit rather than the request.
 */
export async function queryOffset(
  uploadUrl: string,
  total: number,
  send: UploadSend = http1Fetch,
): Promise<{ done: true; body: string } | { done: false; offset: number }> {
  const res = await send(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Range': `bytes */${total}`, 'Content-Length': '0' },
  });

  if (res.status === 200 || res.status === 201) {
    return { done: true, body: await res.text() };
  }
  if (res.status !== 308) {
    throw new ResumableUploadError(res.status, await res.text());
  }

  // No Range header means the server has nothing yet.
  const range = res.headers.get('Range');
  const match = range?.match(/bytes=0-(\d+)/);
  return { done: false, offset: match ? parseInt(match[1], 10) + 1 : 0 };
}

export interface UploadProgress {
  /** Bytes the session already holds, when an earlier attempt is carried on. */
  from?: number;
  /** After each stored chunk. */
  onProgress?: (sent: number, total: number) => void;
  /** Awaited before the chunk that completes the video. Past it, a lost answer may be a published video. */
  onLastChunk?: () => Promise<void>;
}

/**
 * Send the file to an already-initiated session and return the video resource.
 *
 * `contentType` goes on every chunk because Google matches it against the
 * `X-Upload-Content-Type` declared when the session was opened.
 */
export async function uploadInChunks(
  uploadUrl: string,
  source: RangeSource,
  contentType: string,
  send: UploadSend = http1Fetch,
  progress: UploadProgress = {},
): Promise<Record<string, unknown>> {
  const total = source.size;
  if (total <= 0) {
    throw new Error('Cannot upload an empty video file to YouTube.');
  }

  let offset = progress.from ?? 0;
  let attempts = 0;

  /**
   * After a failed chunk, ask the session how far it got. The question spends
   * the same attempt budget: a reset on the status query used to escape the
   * loop at once, failing an upload that still had retries left.
   * `giveUp` throws the failure that started this, once the budget is gone.
   */
  const resume = async (giveUp: () => never) => {
    let fail = giveUp;
    for (;;) {
      if (++attempts >= MAX_CHUNK_ATTEMPTS) return fail();
      try {
        return await queryOffset(uploadUrl, total, send);
      } catch (error) {
        // error-reporting: log-only — a transport failure or 5xx on the status
        // query is retried here and thrown once the attempt budget is spent
        if (error instanceof ResumableUploadError && !isRetryableStatus(error.status)) throw error;
        fail = () => {
          throw error;
        };
      }
    }
  };

  while (offset < total) {
    const end = Math.min(offset + CHUNK_BYTES, total) - 1;
    const chunk = await source.readRange(offset, end);
    if (end === total - 1) await progress.onLastChunk?.();

    let res: Response;
    try {
      res = await send(uploadUrl, {
        method: 'PUT',
        headers: {
          'Content-Type': contentType,
          'Content-Length': String(chunk.length),
          'Content-Range': `bytes ${offset}-${end}/${total}`,
        },
        // A fresh view of exactly this chunk. `chunk.buffer` is the pooled
        // allocator's arena and would send unrelated bytes.
        body: new Uint8Array(chunk),
      });
    } catch (networkError) {
      // error-reporting: log-only — a transport failure is retried below and
      // only escapes once the attempt budget is spent, which the throw carries
      const resumed = await resume(() => {
        throw networkError;
      });
      if (resumed.done) return JSON.parse(resumed.body) as Record<string, unknown>;
      offset = resumed.offset;
      continue;
    }

    // Done. The final chunk answers with the created video.
    if (res.status === 200 || res.status === 201) {
      return (await res.json()) as Record<string, unknown>;
    }

    // More to send. Trust the server's offset over our own arithmetic: it is
    // authoritative about what it actually stored.
    if (res.status === 308) {
      attempts = 0;
      const match = res.headers.get('Range')?.match(/bytes=0-(\d+)/);
      offset = match ? parseInt(match[1], 10) + 1 : end + 1;
      progress.onProgress?.(offset, total);
      continue;
    }

    const refusal = new ResumableUploadError(res.status, await res.text(), res.status !== 404 && res.status !== 410);
    if (isRetryableStatus(res.status)) {
      const resumed = await resume(() => {
        throw refusal;
      });
      if (resumed.done) return JSON.parse(resumed.body) as Record<string, unknown>;
      offset = resumed.offset;
      continue;
    }

    throw refusal;
  }

  // Every byte was accepted but no chunk carried the final response. Ask.
  const finished = await queryOffset(uploadUrl, total, send);
  if (finished.done) return JSON.parse(finished.body) as Record<string, unknown>;
  throw new Error('YouTube accepted the whole video but never returned it.');
}
