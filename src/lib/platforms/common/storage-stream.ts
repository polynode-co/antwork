import { randomBytes } from 'crypto';
import { Readable } from 'stream';
import { readVideoDurationSeconds, readVideoTrackInfo, type VideoTrackInfo } from './video-metadata';

/**
 * Video bytes from Firebase Storage without holding the file in memory.
 *
 * The publishers used to `file.download()` a whole video into a Buffer, and
 * Facebook then copied it twice more (ArrayBuffer, Blob) before uploading. A
 * few 50-200 MB videos scheduled for the same minute could take the 1 GiB app
 * instance over its limit and have it killed, with every request on it
 * answering 503. Everything here reads a byte
 * range or a stream instead.
 */

/** The part of `@google-cloud/storage`'s File these helpers use. */
export interface StoredFile {
  createReadStream(options?: { start?: number; end?: number }): NodeJS.ReadableStream;
  download(options?: { start?: number; end?: number }): Promise<[Buffer]>;
}

/**
 * `fetch` options for a streamed request body: Node's fetch (undici) refuses a
 * stream body without `duplex: 'half'`, which the DOM `RequestInit` type does
 * not know about.
 */
export function streamedInit(init: RequestInit & { body: ReadableStream<Uint8Array> }): RequestInit {
  return { ...init, duplex: 'half' } as RequestInit;
}

/** Bytes `start` to `end` (inclusive, as Content-Range counts) of a stored file, as a fetch body. */
export function storageRangeBody(file: StoredFile, start: number, end: number): ReadableStream<Uint8Array> {
  return Readable.toWeb(Readable.from(file.createReadStream({ start, end }))) as ReadableStream<Uint8Array>;
}

/**
 * A `multipart/form-data` body with one file part streamed from storage, and
 * the exact Content-Length (the file's size is known, so the upload needs no
 * chunked encoding). Same fields, same file part as the `FormData` it
 * replaces, so the platform sees an identical request.
 */
export function streamedMultipart(
  fields: Record<string, string>,
  part: { name: string; filename: string; contentType: string; size: number; file: StoredFile }
): { body: ReadableStream<Uint8Array>; headers: Record<string, string> } {
  const boundary = `----antwork${randomBytes(12).toString('hex')}`;
  const quote = (s: string) => s.replace(/["\r\n]/g, '_');
  const head = Buffer.from(
    Object.entries(fields)
      .map(([k, v]) => `--${boundary}\r\nContent-Disposition: form-data; name="${quote(k)}"\r\n\r\n${v}\r\n`)
      .join('') +
      `--${boundary}\r\nContent-Disposition: form-data; name="${quote(part.name)}"; filename="${quote(part.filename)}"\r\n` +
      `Content-Type: ${part.contentType}\r\n\r\n`,
    'utf8'
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');

  async function* bytes() {
    yield head;
    for await (const chunk of part.file.createReadStream()) yield chunk as Buffer;
    yield tail;
  }

  return {
    body: Readable.toWeb(Readable.from(bytes())) as ReadableStream<Uint8Array>,
    headers: {
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
      'Content-Length': String(head.length + part.size + tail.length),
    },
  };
}

/** A `moov` box bigger than this is not read; the duration is then unknown. */
const MOOV_MAX_BYTES = 32 * 1024 * 1024;

/**
 * An MP4/MOV video's `moov` box, read from storage without downloading the
 * media: the top-level box headers are walked with 16-byte range reads to find
 * `moov` (at the front of a streamable file, at the back otherwise), and only
 * that box is read. Null when there is none, it is too big, or a read fails.
 */
async function readStoredMoov(file: StoredFile, size: number): Promise<Buffer | null> {
  try {
    let offset = 0;
    for (let guard = 0; guard < 1000 && offset + 8 <= size; guard++) {
      const [head] = await file.download({ start: offset, end: Math.min(offset + 15, size - 1) });
      if (head.length < 8) return null;
      let boxSize = head.readUInt32BE(0);
      const type = head.toString('latin1', 4, 8);
      if (boxSize === 1) {
        if (head.length < 16) return null;
        const large = head.readBigUInt64BE(8);
        if (large > BigInt(Number.MAX_SAFE_INTEGER)) return null;
        boxSize = Number(large);
      } else if (boxSize === 0) {
        boxSize = size - offset;
      }
      if (boxSize < 8) return null;

      if (type === 'moov') {
        if (boxSize > MOOV_MAX_BYTES) return null;
        const [moov] = await file.download({ start: offset, end: Math.min(offset + boxSize, size) - 1 });
        return moov;
      }
      offset += boxSize;
    }
    return null;
  } catch (error) {
    // error-reporting: log-only — an unreadable header is "unknown", which
    // never blocks a publish; the platform still enforces its own rules.
    console.warn('[video header] could not read the moov box from storage:', error instanceof Error ? error.message : error);
    return null;
  }
}

/**
 * An MP4/MOV video's duration, read from its `moov` box in storage.
 *
 * Null means unknown, never zero, and unknown never blocks a publish (see
 * `video-duration-check.ts`); a read that fails is unknown too.
 */
export async function readStoredVideoDurationSeconds(file: StoredFile, size: number): Promise<number | null> {
  const moov = await readStoredMoov(file, size);
  return moov ? readVideoDurationSeconds(moov) : null;
}

/** An MP4/MOV video's picture size and frame rate, read from its `moov` box in storage. */
export async function readStoredVideoTrackInfo(file: StoredFile, size: number): Promise<VideoTrackInfo | null> {
  const moov = await readStoredMoov(file, size);
  return moov ? readVideoTrackInfo(moov) : null;
}
