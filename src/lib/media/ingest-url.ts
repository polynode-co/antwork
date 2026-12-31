/**
 * Store the file a public URL points at in a workspace's media library: the
 * server-side half of `add_media(url=…)` and `POST /api/v1/media` `{url}`.
 *
 * A TypeScript port of the agent's `_add_from_url` storage path
 * (`fetch_and_upload_from_url`, `store_bytes`, `classify_media_bytes`,
 * `sniff_media_type` in `agent-service/app/storage/firebase_storage.py`), kept
 * to its decisions so the MCP result does not move when the agent calls this
 * instead:
 *
 * - **the fetch** is `ssrfSafeFetch`: http(s) on the default port only, every
 *   host and redirect hop resolved and refused unless public, the body capped
 *   at `uploadLimits.urlFetchBytes` while it streams;
 * - **the bytes decide the type**, never the remote's Content-Type or the
 *   link's name (otherwise JSON and HTML could be stored as "images"). PNG,
 *   JPEG, GIF, WebP, AVIF, MP4, MOV, WebM and PDF; SVG and HEIC are refused;
 * - **caps** from `platform-rules.json` `uploadLimits`: images `imageBytes`,
 *   video and PDF `urlFetchBytes` (a link is fetched whole into memory);
 * - **the object** goes to `workspaces/<wid>/media/upload-<ms>-<8hex>.<ext>`,
 *   the extension from the sniffed type, with a Firebase download token;
 * - **the library record** through `library.ts` (`registerMedia`), with the
 *   type and name the agent derives, and a video's length when its `mvhd` can
 *   be read (ffprobe in the agent; an absent length never blocks a publish).
 *
 * - **a drive share link** (Google Drive, Docs, Slides, Dropbox, OneDrive) is fetched
 *   from the address that serves its file (`share-links.ts`); the library
 *   keeps the name the drive gives it.
 *
 * Every failure but the store is the caller's link, so it is a code, not an
 * `$exception`: `remote_http_error`, `not_a_file`, `unsupported_type`,
 * `too_large`, `empty_file`, `blocked_url`, `fetch_timeout`, `fetch_failed`,
 * and for a drive link `private_link` (the drive withheld the file) or
 * `folder_link`, and `design_link` for a Canva or InVideo page (the file has
 * to be exported from the tool first).
 * `storage_failed` is ours and reported. `storage_limit_reached` is the
 * owner's plan (`storage-limit.ts`), checked once the size is known and before
 * anything is stored; it carries the `refusal` each surface words.
 */

import { createHash, randomBytes, randomUUID } from 'crypto';
import rules from '@/lib/platforms/common/platform-rules.json';
import { getAdminDb, getAdminStorage } from '@/lib/firebase-admin';
import { readVideoDurationSeconds } from '@/lib/platforms/common/video-metadata';
import { reportServerError } from '@/lib/server-error-reporting';
import { SsrfError, ssrfSafeFetch } from '@/lib/ssrf-safe-fetch';
import type { MediaSavedVia } from './video-details';
import { MEDIA_COLLECTION, mediaKindFromSource, mediaNameFromSource, registerMedia, type MediaKind } from './library';
import {
  designToolLink,
  driveConfirmDownloadUrl,
  driveFileId,
  driveFileLink,
  driveWithheldFile,
  driveWithheldReason,
  filenameFromContentDisposition,
  resolveShareLink,
  type DesignTool,
  type DriveWithheldReason,
  type ShareProvider,
} from './share-links';
import { checkMediaStorage, workspaceOwnerStorage, type MediaStorage, type StorageRefusal } from './storage-limit';
import { firebaseDownloadUrl } from './storage-origin';

const IMAGE_MAX_BYTES: number = rules.uploadLimits.imageBytes;
/** A link is read whole into memory before it is stored, so it has its own, lower cap. */
export const URL_FETCH_MAX_BYTES: number = rules.uploadLimits.urlFetchBytes;
/** Below this a recognised media file is a truncated one. */
const MIN_MEDIA_BYTES = 100;
/** The agent's `httpx.Client(timeout=60)`. */
const FETCH_TIMEOUT_MS = 60_000;

export type IngestFailureCode =
  | 'remote_http_error'
  | 'not_a_file'
  | 'unsupported_type'
  | 'too_large'
  | 'empty_file'
  | 'blocked_url'
  | 'fetch_timeout'
  | 'fetch_failed'
  | 'private_link'
  | 'folder_link'
  | 'design_link'
  | 'storage_failed'
  | 'storage_limit_reached';

/** Why a URL did not become a stored file. The agent's `UrlUploadFailure`. */
export interface IngestFailure {
  code: IngestFailureCode;
  /** With `private_link` / `folder_link`: whose drive; with `design_link`, which tool. */
  provider?: ShareProvider | DesignTool;
  status?: number;
  size?: number;
  maxSize?: number;
  /** With a Google Drive `private_link`: why Drive withheld it, when its answer says. */
  reason?: DriveWithheldReason;
  /** With `storage_limit_reached`: the plan's refusal. */
  refusal?: StorageRefusal;
}

export interface IngestedMedia {
  mediaId: string;
  url: string;
  type: MediaKind;
  mimeType: string;
  size: number;
  durationSeconds: number | null;
}

const MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
  'application/pdf': 'pdf',
};

const startsWith = (data: Buffer, bytes: number[] | string, at = 0) => {
  const want = typeof bytes === 'string' ? Buffer.from(bytes, 'latin1') : Buffer.from(bytes);
  return data.length >= at + want.length && data.subarray(at, at + want.length).equals(want);
};

/**
 * The MIME type of a supported image, video or PDF, from its magic bytes; null
 * for anything else (SVG included: it can carry script). Port of `sniff_media_type`.
 */
export function sniffMediaType(data: Buffer): string | null {
  if (startsWith(data, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(data, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(data, 'GIF87a') || startsWith(data, 'GIF89a')) return 'image/gif';
  if (startsWith(data, 'RIFF') && startsWith(data, 'WEBP', 8)) return 'image/webp';
  if (startsWith(data, '%PDF-')) return 'application/pdf';
  if (startsWith(data, [0x1a, 0x45, 0xdf, 0xa3])) return 'video/webm';
  if (startsWith(data, 'ftyp', 4)) {
    const brand = data.subarray(8, 12).toString('latin1');
    if (brand === 'avif' || brand === 'avis') return 'image/avif';
    if (['heic', 'heix', 'hevc', 'heim', 'heis', 'mif1', 'msf1'].includes(brand)) return null;
    if (brand === 'qt  ') return 'video/quicktime';
    return 'video/mp4';
  }
  return null;
}

export function looksLikeHtml(data: Buffer): boolean {
  const head = data.subarray(0, 512).toString('latin1').replace(/^\s+/, '').toLowerCase();
  return ['<!doctype html', '<html', '<head', '<body'].some((p) => head.startsWith(p)) || head.includes('<html');
}

/** The sniffed type of `data`, or why it cannot be stored. Port of `classify_media_bytes`. */
export function classifyMediaBytes(data: Buffer, maxVideoPdfBytes: number): string | IngestFailure {
  if (!data.length) return { code: 'empty_file', size: 0 };
  const contentType = sniffMediaType(data);
  if (!contentType) return { code: looksLikeHtml(data) ? 'not_a_file' : 'unsupported_type' };
  const large = contentType === 'application/pdf' || contentType.startsWith('video/');
  const maxSize = large ? maxVideoPdfBytes : IMAGE_MAX_BYTES;
  if (data.length < MIN_MEDIA_BYTES) return { code: 'empty_file', size: data.length };
  if (data.length > maxSize) return { code: 'too_large', size: data.length, maxSize };
  return contentType;
}

/** The host, for logs only: a signed URL's path and query are a credential. */
function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase() || '<no host>';
  } catch {
    // error-reporting: log-only — an unparseable URL has no host to log.
    return '<unparseable>';
  }
}

/**
 * Sent on every fetch. Undici's default `User-Agent: node` is refused outright by
 * some CDN WAFs (Canva's signed export links answered 403s, Oct 2026), so say
 * who is fetching, honestly, in the form those hosts accept.
 */
export const MEDIA_FETCH_HEADERS: Record<string, string> = {
  'User-Agent': 'Mozilla/5.0 (compatible; AntworkMediaFetch/1.0; +https://antwork.io)',
  Accept: 'image/*,video/*,application/pdf;q=0.9,*/*;q=0.5',
};

/**
 * Wikimedia's User-Agent policy (meta.wikimedia.org/wiki/User-Agent_policy)
 * wants a bot to name itself with a contact, and answers a browser-like agent
 * from a datacenter with 429 (Commons images refused). Sent only
 * to its media hosts; everyone else keeps `MEDIA_FETCH_HEADERS`.
 */
export const WIKIMEDIA_FETCH_HEADERS: Record<string, string> = {
  ...MEDIA_FETCH_HEADERS,
  'User-Agent': 'AntworkBot/1.0 (https://antwork.io; iker.gonzalez@antwork.io)',
};

const WIKIMEDIA_HOSTS = new Set(['upload.wikimedia.org', 'commons.wikimedia.org']);

/** The longest `Retry-After` a Wikimedia 429 is waited out for, once. */
export const WIKIMEDIA_MAX_RETRY_AFTER_SECONDS = 10;

/** Whole seconds in a `Retry-After` of delta-seconds form; null for a date or nothing. */
function retryAfterSeconds(header: string | null): number | null {
  if (!header || !/^\s*\d+\s*$/.test(header)) return null;
  return Number(header.trim());
}

/** The `<Code>` of an S3/CloudFront XML error body (e.g. AccessDenied vs ExpiredToken), for logs only. */
export function remoteErrorCode(body: Buffer): string | null {
  const match = /<Code>([A-Za-z]{1,64})<\/Code>/.exec(body.subarray(0, 2048).toString('latin1'));
  return match ? match[1] : null;
}

interface Fetched {
  body: Buffer;
  /** The name the host gave the file (`Content-Disposition`), if any. */
  filename: string | null;
}

/**
 * Fetch `sourceUrl` (SSRF-safe), or the failure. Port of the fetch half of
 * `fetch_and_upload_from_url`. A share link whose file the drive withholds is
 * `private_link`, not the HTTP status or `not_a_file` its page would be.
 */
async function fetchSource(sourceUrl: string, provider: ShareProvider | null = null): Promise<Fetched | IngestFailure> {
  const host = hostOf(sourceUrl);
  const wikimedia = WIKIMEDIA_HOSTS.has(host);
  const fetchOnce = (url: string = sourceUrl) =>
    ssrfSafeFetch(url, {
      allowedProtocols: ['http:', 'https:'],
      defaultPortOnly: true,
      maxBytes: URL_FETCH_MAX_BYTES,
      timeoutMs: FETCH_TIMEOUT_MS,
      maxRedirects: 5,
      headers: wikimedia ? WIKIMEDIA_FETCH_HEADERS : MEDIA_FETCH_HEADERS,
    });
  try {
    let res = await fetchOnce();
    if (wikimedia && res.status === 429) {
      // Polite rate: one wait of what Wikimedia asks, if it is short, then
      // one more try. Longer or absent, the 429 is the answer.
      const wait = retryAfterSeconds(res.headers.get('retry-after'));
      if (wait !== null && wait <= WIKIMEDIA_MAX_RETRY_AFTER_SECONDS) {
        // error-reporting: log-only — a third-party host's rate limit, waited out once.
        console.warn(`[ingest-url] ${host} -> 429, retrying once after ${wait}s`);
        await new Promise((resolve) => setTimeout(resolve, wait * 1000));
        res = await fetchOnce();
      }
    }
    if (provider === 'google_drive' && res.status === 200 && looksLikeHtml(res.body)) {
      // A large file Drive cannot virus-scan can still answer its warning
      // form despite `confirm=t`; the form's own download serves the file.
      const confirmUrl = driveConfirmDownloadUrl(res.body);
      if (confirmUrl) {
        // error-reporting: log-only — Drive's large-file page, followed once.
        console.warn('[ingest-url] google_drive virus-scan page, following its download');
        res = await fetchOnce(confirmUrl);
      }
    }
    if (provider && driveWithheldFile(provider, { status: res.status, finalUrl: res.finalUrl, html: looksLikeHtml(res.body) })) {
      const reason = provider === 'google_drive' ? driveWithheldReason(res) : undefined;
      // error-reporting: log-only — the user's sharing setting, answered with a code.
      console.warn(`[ingest-url] ${provider} withheld the file (${res.status}${reason ? `, ${reason}` : ''})`);
      return {
        code: 'private_link',
        provider: provider!,
        ...(res.status !== 200 ? { status: res.status } : {}),
        ...(reason ? { reason } : {}),
      };
    }
    if (res.status !== 200) {
      // error-reporting: log-only — a user-supplied URL that answers non-200
      // is their link, not a line of our code. The body's error code tells an
      // expired signed link from a blocked one; it is logged, never returned.
      const remoteCode = remoteErrorCode(res.body);
      console.warn(`[ingest-url] ${host} -> ${res.status}${remoteCode ? ` (${remoteCode})` : ''}`);
      return { code: 'remote_http_error', status: res.status };
    }
    return { body: res.body, filename: filenameFromContentDisposition(res.headers.get('content-disposition')) };
  } catch (error) {
    // error-reporting: log-only — every branch below is the caller's link or
    // the remote host, answered with its code (see each).
    if (error instanceof SsrfError) {
      if (/^Response exceeds/.test(error.message)) {
        // error-reporting: log-only — the caller's file is over the cap.
        console.warn(`[ingest-url] ${host} exceeds ${URL_FETCH_MAX_BYTES} bytes`);
        return { code: 'too_large', maxSize: URL_FETCH_MAX_BYTES };
      }
      // error-reporting: log-only — a refused URL is the caller's input (often
      // a deliberate probe); each filing an `$exception` would hand the repair
      // loop a PR to write per attempt.
      console.warn(`[ingest-url] refused ${host}: ${error.message}`);
      return { code: 'blocked_url' };
    }
    const code = (error as { code?: string; cause?: { code?: string } }).code ?? (error as { cause?: { code?: string } }).cause?.code;
    if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') {
      // error-reporting: log-only — a host that does not resolve is refused
      // as the agent's `resolve_public` refuses it.
      console.warn(`[ingest-url] ${host} does not resolve`);
      return { code: 'blocked_url' };
    }
    if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
      // error-reporting: log-only — a slow third-party host.
      console.warn(`[ingest-url] fetch timed out for ${host}`);
      return { code: 'fetch_timeout' };
    }
    // error-reporting: log-only — fetch of an arbitrary third-party URL (DNS,
    // TLS, connection reset).
    console.warn(`[ingest-url] fetch failed for ${host}: ${error instanceof Error ? error.name : 'error'}`);
    return { code: 'fetch_failed' };
  }
}

/** Store checked bytes under the workspace's media folder; its download URL. Port of `store_bytes`'s write. */
export async function storeBytes(workspaceId: string, data: Buffer, contentType: string, prefix = 'upload'): Promise<string> {
  const ext = MIME_TO_EXT[contentType] ?? 'bin';
  const path = `workspaces/${workspaceId}/media/${prefix}-${Date.now()}-${randomBytes(4).toString('hex')}.${ext}`;
  const bucket = getAdminStorage().bucket();
  const token = randomUUID();
  // `resumable: false`: the bytes are already whole in memory, so a resumable
  // session only adds its own round trip before the upload starts.
  await bucket.file(path).save(data, {
    resumable: false,
    metadata: { contentType, metadata: { firebaseStorageDownloadTokens: token } },
  });
  return firebaseDownloadUrl(bucket.name, path, token);
}

/** How long a fetched link's stored copy stands in for fetching it again. */
export const INGEST_REUSE_MS = 24 * 60 * 60 * 1000;

/**
 * The library keeps a hash of the link, never the link: a signed URL carries
 * its credential in the query string.
 */
export function sourceUrlHash(sourceUrl: string): string {
  // A Drive file has many link spellings (`?usp=drivesdk`, `open?id=`, a
  // pick from Google Drive): all are one file, keyed on its id.
  const driveId = driveFileId(sourceUrl);
  return createHash('sha256').update(driveId ? driveFileLink(driveId) : sourceUrl).digest('hex');
}

/**
 * The file this workspace stored from `sourceUrl` in the last 24 hours, if its
 * library record is still there. A scheduler can attach the same video to a
 * new post every 30 seconds, re-downloading it each time until the URL rate
 * limit refuses the rest. Queried on the hash alone
 * (its single-field index) and filtered here, so it needs no composite index.
 */
export async function findRecentIngest(workspaceId: string, sourceUrl: string): Promise<IngestedMedia | null> {
  try {
    const snap = await getAdminDb()
      .collection(MEDIA_COLLECTION)
      .where('sourceUrlHash', '==', sourceUrlHash(sourceUrl))
      .limit(20)
      .get();
    const since = Date.now() - INGEST_REUSE_MS;
    let best: { at: number; media: IngestedMedia } | null = null;
    for (const doc of snap.docs) {
      const d = doc.data();
      if (d.workspaceId !== workspaceId || typeof d.url !== 'string') continue;
      const raw = d.uploadedAt;
      const at = raw instanceof Date ? raw.getTime() : typeof raw?.toMillis === 'function' ? raw.toMillis() : NaN;
      if (!(at >= since) || (best && best.at >= at)) continue;
      best = {
        at,
        media: {
          mediaId: doc.id,
          url: d.url,
          type: d.type as MediaKind,
          mimeType: typeof d.mimeType === 'string' ? d.mimeType : '',
          size: typeof d.size === 'number' ? d.size : 0,
          durationSeconds: typeof d.durationSeconds === 'number' ? d.durationSeconds : null,
        },
      };
    }
    return best?.media ?? null;
  } catch (error) {
    // error-reporting: log-only — a failed lookup only means fetching the link again.
    console.warn('[ingest-url] reuse lookup failed', error);
    return null;
  }
}

/**
 * Fetch `sourceUrl`, store it in `workspaceId`'s media folder and add it to
 * the library as `userId`'s. The caller has checked the workspace is theirs.
 * A link this workspace stored in the last 24 hours answers with that file
 * (`reused: true`) and is not fetched again.
 */
export async function ingestUrl(input: {
  workspaceId: string;
  userId: string;
  sourceUrl: string;
  savedVia: MediaSavedVia;
  /** Filled with where the time went, for a caller that answers with it (`serverTiming`). */
  timings?: IngestTimings;
}): Promise<IngestOutcome> {
  const timings = input.timings ?? {};
  const outcome = await ingestUrlTimed(input, timings);
  if (timings.fetch !== undefined) {
    const result = outcome.ok ? `stored ${outcome.media.size} bytes` : `refused (${outcome.failure.code})`;
    console.info(`[ingest-url] ${hostOf(input.sourceUrl)} ${result}: ${formatTimings(timings)}`);
  }
  return outcome;
}

type IngestOutcome = { ok: true; media: IngestedMedia; reused: boolean } | { ok: false; failure: IngestFailure };

/**
 * Milliseconds per phase of one ingest, each present once it ran: the 24-hour
 * reuse `lookup`, the link's `fetch`, the plan `check` (what was left of it
 * after the fetch), the bucket `store` and the library `register`.
 */
export interface IngestTimings {
  lookup?: number;
  fetch?: number;
  check?: number;
  store?: number;
  register?: number;
}

const TIMING_PHASES = ['lookup', 'fetch', 'check', 'store', 'register'] as const;

async function timed<T>(timings: IngestTimings, phase: keyof IngestTimings, run: () => Promise<T>): Promise<T> {
  const started = performance.now();
  try {
    return await run();
  } finally {
    timings[phase] = Math.round(performance.now() - started);
  }
}

function formatTimings(timings: IngestTimings): string {
  return TIMING_PHASES.filter((p) => timings[p] !== undefined).map((p) => `${p}=${timings[p]}ms`).join(' ');
}

/** A `Server-Timing` header value for the phases that ran; null when none did. */
export function serverTiming(timings: IngestTimings): string | null {
  const parts = TIMING_PHASES.filter((p) => timings[p] !== undefined).map((p) => `${p};dur=${timings[p]}`);
  return parts.length ? parts.join(', ') : null;
}

async function ingestUrlTimed(
  input: { workspaceId: string; userId: string; sourceUrl: string; savedVia: MediaSavedVia },
  timings: IngestTimings,
): Promise<IngestOutcome> {
  const { workspaceId, userId, sourceUrl } = input;
  const tool = designToolLink(sourceUrl);
  if (tool) {
    // error-reporting: log-only — a design tool's page is the caller's input.
    console.warn(`[ingest-url] ${tool} design link refused`);
    return { ok: false, failure: { code: 'design_link', provider: tool } };
  }
  const share = resolveShareLink(sourceUrl);
  if (share && 'refusal' in share) {
    // error-reporting: log-only — a folder link is the caller's input.
    console.warn(`[ingest-url] ${share.provider} folder link refused`);
    return { ok: false, failure: { code: share.refusal, provider: share.provider } };
  }
  const recent = await timed(timings, 'lookup', () => findRecentIngest(workspaceId, sourceUrl));
  if (recent) return { ok: true, media: recent, reused: true };
  // The owner's plan does not depend on the file, so its reads run during the
  // download instead of after it.
  const storage = workspaceOwnerStorage(workspaceId, userId, { measure: false });
  // error-reporting: log-only — awaited (and reported) by `checkMediaStorage`;
  // this only keeps a refused link, which never checks, from leaving it unhandled.
  storage.catch(() => undefined);
  const result = await timed(timings, 'fetch', () => fetchSource(share?.fetchUrl ?? sourceUrl, share?.provider ?? null));
  if (!('body' in result)) return { ok: false, failure: result };
  const fetched = result.body;
  // A share link's path names a page (`…/view`), so the drive's own file name is the hint.
  const nameHint = share ? result.filename : sourceUrl;

  return storeFetchedMedia({
    workspaceId,
    userId,
    data: fetched,
    nameHint,
    sourceKey: sourceUrl,
    logHost: hostOf(sourceUrl),
    savedVia: input.savedVia,
    storage,
    timings,
  });
}

/**
 * Check fetched bytes (type, size, the owner's storage), store them and add
 * them to the library, keyed on `sourceKey` for the 24-hour reuse. The second
 * half of `ingestUrl`, shared with a pick from Google Drive (`drive-import.ts`).
 */
export async function storeFetchedMedia(input: {
  workspaceId: string;
  userId: string;
  data: Buffer;
  /** The file's name or its link: the library name and the image/document guess. */
  nameHint: string | null;
  sourceKey: string;
  /** For log lines only. */
  logHost: string;
  savedVia: MediaSavedVia;
  /** The owner's storage, already being read (`checkMediaStorage`'s `storage`). */
  storage?: Promise<MediaStorage>;
  timings?: IngestTimings;
}): Promise<{ ok: true; media: IngestedMedia; reused: false } | { ok: false; failure: IngestFailure }> {
  const { workspaceId, userId, data: fetched, nameHint, sourceKey, logHost } = input;
  const timings = input.timings ?? {};
  const checked = classifyMediaBytes(fetched, URL_FETCH_MAX_BYTES);
  if (typeof checked !== 'string') {
    // error-reporting: log-only — the caller's file is not one we store.
    console.warn(`[ingest-url] ${logHost} refused (${checked.code})`);
    return { ok: false, failure: checked };
  }

  const storage = await timed(timings, 'check', () =>
    checkMediaStorage({ workspaceId, actorId: userId, incomingBytes: fetched.length, storage: input.storage }),
  );
  if (!storage.ok) {
    // error-reporting: log-only — the owner's plan, answered with a code.
    console.warn(`[ingest-url] storage limit reached for workspace ${workspaceId}`);
    return { ok: false, failure: { code: 'storage_limit_reached', size: fetched.length, refusal: storage.refusal } };
  }

  let url: string;
  try {
    url = await timed(timings, 'store', () => storeBytes(workspaceId, fetched, checked));
  } catch (error) {
    // The store is ours: reported, and answered `storage_failed`.
    await reportServerError(error, 'media.ingest_url_store', { distinctId: userId, workspaceId });
    return { ok: false, failure: { code: 'storage_failed' } };
  }

  const type = mediaKindFromSource(nameHint, checked);
  // The agent measures only a video it typed as one (`_measure_video_duration`, then
  // the media-register route keeps it for a `video` record).
  const durationSeconds = type === 'video' && checked.startsWith('video/') ? readVideoDurationSeconds(fetched) : null;
  const mediaId = await timed(timings, 'register', () =>
    registerMedia({
      workspaceId,
      userId,
      url,
      name: mediaNameFromSource(nameHint, checked),
      type,
      size: fetched.length,
      durationSeconds,
      source: { urlHash: sourceUrlHash(sourceKey), mimeType: checked },
      savedVia: input.savedVia,
    }),
  );
  return { ok: true, media: { mediaId, url, type, mimeType: checked, size: fetched.length, durationSeconds }, reused: false };
}
