import { isPreflightRejection, PreflightRejectionError } from './error-parser';
import { extractFirebaseStorageUrl } from './media-specs';

/**
 * A post never goes out with some of its attached files missing (#3556).
 *
 * The LinkedIn, Facebook, Threads and X publishers used to carry on with
 * whatever uploaded and refuse only when no file did: on 2026-11-27 a scheduled
 * multi-image LinkedIn post went out with 2 of its images missing after a
 * connect timeout, marked published, with nothing recording the loss. The
 * YouTube, TikTok and Pinterest publishers had the same hole in another shape:
 * a first file they could not read was skipped for the next one.
 *
 * Now a publisher stops at the first file that does not go through, before it
 * creates anything on the network, and throws one of these:
 *   - a network failure or an answer a later attempt can get past (408, 425,
 *     429, 5xx, or Meta's `is_transient`): a plain Error the publish route
 *     retries;
 *   - any other answer: a plain Error that keeps the status and the
 *     platform's body, so the route's classifiers still see a dead token or a
 *     missing Page permission, and `parsePlatformError` names the file
 *     (`mediaFileRefusalAdvice`, in error-parser.ts) when nothing more
 *     specific matched;
 *   - a file Antwork itself cannot use: a `PreflightRejectionError` naming it.
 * Extras with their own handling (a first comment, captions, a cover) are not
 * the post's attached media and stay as they are.
 */

/**
 * Thrown by the helpers below. Branded, so a publisher's per-file `catch`
 * passes an error it already built through unchanged (see `isPreflightRejection`
 * for why a brand and not `instanceof`).
 */
class MediaFileError extends Error {
  readonly isMediaFileError = true as const;

  /** The network failure underneath, kept for the log and the event (#3617). */
  readonly cause?: unknown;

  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = 'MediaFileError';
    if (cause !== undefined) this.cause = cause;
  }
}

function isMediaFileError(error: unknown): error is MediaFileError {
  return error instanceof Error && (error as Partial<MediaFileError>).isMediaFileError === true;
}

/** The file's name in storage, without parentheses (see `mediaFileLabel`). */
function storedFileName(mediaUrl: string): string | null {
  const storageUrl = extractFirebaseStorageUrl(mediaUrl) ?? mediaUrl;
  let path = storageUrl.match(/\/o\/(.+?)(?:\?|$)/)?.[1] ?? storageUrl.split('?')[0];
  try {
    path = decodeURIComponent(path);
  } catch {
    // error-reporting: log-only — an undecodable path keeps its raw form; it is only a label
  }
  const name = path.split('/').pop()?.replace(/[()]/g, '').trim();
  return name || null;
}

/**
 * How a failure names one of the post's files: its place among them and its
 * name, e.g. `file 2 of 3 "photo.jpg"`. Parentheses are dropped from the name:
 * the error parser reads the first `(NNN)` in a message as its HTTP status.
 */
export function mediaFileLabel(mediaUrl: string, index: number, total: number): string {
  const place = total > 1 ? `file ${index + 1} of ${total}` : 'the file';
  const name = storedFileName(mediaUrl);
  return name ? `${place} "${name}"` : place;
}

/** An HTTP answer a later attempt can get past. */
export function isTransientStatus(status: number): boolean {
  return status === 408 || status === 425 || status === 429 || status >= 500;
}

const NETWORK_CODES = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'ECONNABORTED',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
  'UND_ERR_SOCKET',
  'UND_ERR_CLOSED',
]);

/**
 * A failure with no HTTP answer behind it: undici's `TypeError: fetch failed`
 * (its `cause` names the connect timeout, reset or DNS failure), a socket
 * error code, or a request that timed out. Reading a file from storage fails
 * the same ways.
 */
export function isNetworkFailure(error: unknown, depth = 0): boolean {
  if (!error || typeof error !== 'object' || depth > 4) return false;
  const e = error as { name?: unknown; message?: unknown; code?: unknown; cause?: unknown; errors?: unknown };
  if (e.name === 'TimeoutError' || e.name === 'AbortError') return true;
  if (typeof e.code === 'string' && NETWORK_CODES.has(e.code)) return true;
  if (typeof e.message === 'string' && /fetch failed|socket hang up|other side closed/i.test(e.message)) return true;
  if (Array.isArray(e.errors) && e.errors.some((inner) => isNetworkFailure(inner, depth + 1))) return true;
  return e.cause !== undefined && isNetworkFailure(e.cause, depth + 1);
}

/** The socket code or error name behind a network failure, for the message. */
function networkReason(error: unknown, depth = 0): string | null {
  if (!error || typeof error !== 'object' || depth > 4) return null;
  const e = error as { name?: unknown; code?: unknown; cause?: unknown; errors?: unknown };
  if (typeof e.code === 'string' && NETWORK_CODES.has(e.code)) return e.code;
  const inner = networkReason(e.cause, depth + 1) ??
    (Array.isArray(e.errors) ? e.errors.map((x) => networkReason(x, depth + 1)).find(Boolean) ?? null : null);
  if (inner) return inner;
  return e.name === 'TimeoutError' || e.name === 'AbortError' ? e.name : null;
}

function transientError(platformName: string, file: string, reason: string, cause?: unknown): MediaFileError {
  return new MediaFileError(`${platformName} did not get ${file}: ${reason}. Nothing was posted.`, cause);
}

/**
 * The error for a platform's answer to one file's upload. A status worth
 * waiting out is retried; any other keeps the status and the body for the
 * publish route's classifiers.
 */
export function mediaFileAnswerError(platformName: string, file: string, status: number, body: string): Error {
  // Meta's Graph API marks an error worth retrying in its body, whatever the status.
  if (isTransientStatus(status) || /"is_transient"\s*:\s*true/.test(body)) {
    // `(NNN)` only where the parser should read it: a 408 in parentheses would
    // read as a permanent 4xx.
    const code = status === 429 || status >= 500 ? `(${status})` : `HTTP ${status}`;
    return transientError(platformName, file, `a temporary server error or network problem ${code}`);
  }
  return new MediaFileError(`${platformName} refused ${file} (${status}): ${withoutGraphErrorData(body).slice(0, 500)}`);
}

/**
 * A Graph error body without `error_data`. Meta puts it before
 * `error_subcode`, and with code 368 it holds an opaque blob long enough to
 * push the subcode past the cut above, while the classifiers read the subcode
 * when the message is not in English. Any other body is returned as it is.
 */
function withoutGraphErrorData(body: string): string {
  try {
    const parsed = JSON.parse(body) as { error?: { error_data?: unknown } } | null;
    if (!parsed?.error || typeof parsed.error !== 'object' || !('error_data' in parsed.error)) return body;
    const { error_data: _dropped, ...error } = parsed.error;
    return JSON.stringify({ ...parsed, error });
  } catch {
    // error-reporting: log-only — a body that is not JSON is kept as it is
    return body;
  }
}

/**
 * What a publisher's per-file `catch` throws. A refusal or an error already
 * built here passes through; a network failure, or a storage read that
 * answered a transient status, becomes a retryable error naming the file. Any
 * other exception is rethrown as it is: nothing went out, and the publish route
 * classifies it like any other failure.
 */
export function mediaFileException(platformName: string, file: string, error: unknown): unknown {
  if (isPreflightRejection(error) || isMediaFileError(error)) return error;
  if (isNetworkFailure(error)) {
    return transientError(platformName, file, `the connection failed (${networkReason(error) ?? 'fetch failed'})`, error);
  }
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code === 'number' && isTransientStatus(code)) {
    return transientError(platformName, file, `a temporary server error or network problem HTTP ${code}`);
  }
  return error;
}

/** A file Antwork cannot use on this network: a refusal that names it and says what to do. */
export function mediaFileRefused(platformName: string, file: string, reason: string): PreflightRejectionError {
  return new PreflightRejectionError(
    `${platformName} cannot use ${file}: ${reason}. Nothing was posted. Replace or remove that file, then publish again.`,
  );
}
