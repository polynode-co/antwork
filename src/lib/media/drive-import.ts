import { SsrfError, ssrfSafeFetch } from '@/lib/ssrf-safe-fetch';
import {
  URL_FETCH_MAX_BYTES,
  findRecentIngest,
  storeFetchedMedia,
  type IngestFailure,
  type IngestedMedia,
} from './ingest-url';
import { driveFileLink } from './share-links';

/**
 * Files picked from the user's Google Drive, into the media library.
 *
 * The browser asks Google for a short-lived token with the `drive.file` scope
 * (non-sensitive: Google lets it read only the files the user picks in the
 * Google Picker, so no restricted-scope security assessment) and posts it here
 * with the picked file ids. The token is used for these downloads and dropped:
 * it is never stored or logged, and Antwork keeps no Drive connection.
 *
 * Each file is keyed on its Drive link (`driveFileLink`), so an AI that tried
 * the same file's share link before (`private_link`) gets this copy when it
 * tries again (`findRecentIngest`, 24 hours).
 */

/** Files per pick; the Picker allows more, a carousel needs 10 at most. */
export const DRIVE_PICK_MAX_FILES = 20;

/** A Drive file id: letters, digits, `-` and `_`. */
export const DRIVE_FILE_ID = /^[A-Za-z0-9_-]{10,200}$/;

const DRIVE_API = 'https://www.googleapis.com/drive/v3/files';
const META_TIMEOUT_MS = 15_000;
const DOWNLOAD_TIMEOUT_MS = 60_000;

export type DriveImportFailureCode = IngestFailure['code'] | 'drive_token_invalid' | 'drive_not_granted';

export type DriveImportResult =
  | { fileId: string; ok: true; media: IngestedMedia; reused: boolean }
  | { fileId: string; ok: false; code: DriveImportFailureCode; failure?: IngestFailure };

interface DriveMeta {
  name: string | null;
  mimeType: string | null;
  size: number | null;
}

/** One Drive API call with the user's token; never follows a redirect, so the token goes nowhere else. */
function driveGet(url: string, accessToken: string, maxBytes: number, timeoutMs: number) {
  return ssrfSafeFetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
    maxBytes,
    timeoutMs,
    maxRedirects: 0,
  });
}

/** Drive's answer for a file this token cannot read. */
function refusalFor(status: number): DriveImportFailureCode | null {
  if (status === 401) return 'drive_token_invalid';
  if (status === 403 || status === 404) return 'drive_not_granted';
  return null;
}

async function importOne(input: {
  workspaceId: string;
  userId: string;
  accessToken: string;
  fileId: string;
}): Promise<DriveImportResult> {
  const { workspaceId, userId, accessToken, fileId } = input;
  const sourceKey = driveFileLink(fileId);
  const recent = await findRecentIngest(workspaceId, sourceKey);
  if (recent) return { fileId, ok: true, media: recent, reused: true };

  const id = encodeURIComponent(fileId);
  try {
    const metaRes = await driveGet(
      `${DRIVE_API}/${id}?fields=name,mimeType,size&supportsAllDrives=true`,
      accessToken,
      64 * 1024,
      META_TIMEOUT_MS,
    );
    const metaRefusal = refusalFor(metaRes.status);
    if (metaRefusal) {
      // error-reporting: log-only — the user's token or grant, answered with a code.
      console.warn(`[drive-import] metadata ${metaRes.status}`);
      return { fileId, ok: false, code: metaRefusal };
    }
    if (metaRes.status !== 200) {
      // error-reporting: log-only — Google's answer, returned as remote_http_error.
      console.warn(`[drive-import] metadata ${metaRes.status}`);
      return { fileId, ok: false, code: 'remote_http_error', failure: { code: 'remote_http_error', status: metaRes.status } };
    }
    const raw = JSON.parse(metaRes.body.toString('utf8')) as { name?: unknown; mimeType?: unknown; size?: unknown };
    const meta: DriveMeta = {
      name: typeof raw.name === 'string' ? raw.name : null,
      mimeType: typeof raw.mimeType === 'string' ? raw.mimeType : null,
      size: typeof raw.size === 'string' && /^\d+$/.test(raw.size) ? Number(raw.size) : null,
    };
    // A Google Doc, Sheet or Slides deck has no bytes to download (the
    // Picker shows only images, videos and PDFs, but a link can name one).
    if (meta.mimeType?.startsWith('application/vnd.google-apps.')) {
      return { fileId, ok: false, code: 'unsupported_type', failure: { code: 'unsupported_type' } };
    }
    if (meta.size !== null && meta.size > URL_FETCH_MAX_BYTES) {
      return { fileId, ok: false, code: 'too_large', failure: { code: 'too_large', size: meta.size, maxSize: URL_FETCH_MAX_BYTES } };
    }

    const fileRes = await driveGet(
      `${DRIVE_API}/${id}?alt=media&supportsAllDrives=true`,
      accessToken,
      URL_FETCH_MAX_BYTES,
      DOWNLOAD_TIMEOUT_MS,
    );
    const fileRefusal = refusalFor(fileRes.status);
    if (fileRefusal) {
      // error-reporting: log-only — the user's token or grant, answered with a code.
      console.warn(`[drive-import] download ${fileRes.status}`);
      return { fileId, ok: false, code: fileRefusal };
    }
    if (fileRes.status !== 200) {
      // error-reporting: log-only — Google's answer, returned as remote_http_error.
      console.warn(`[drive-import] download ${fileRes.status}`);
      return { fileId, ok: false, code: 'remote_http_error', failure: { code: 'remote_http_error', status: fileRes.status } };
    }

    const stored = await storeFetchedMedia({
      workspaceId,
      userId,
      data: fileRes.body,
      nameHint: meta.name,
      sourceKey,
      logHost: 'drive.googleapis.com',
      savedVia: 'web',
    });
    if (!stored.ok) return { fileId, ok: false, code: stored.failure.code, failure: stored.failure };
    return { fileId, ok: true, media: stored.media, reused: false };
  } catch (error) {
    // error-reporting: log-only — every branch is Google's answer or network
    // (an over-cap file, a timeout, a failed connection), answered with its code.
    if (error instanceof SsrfError && /^Response exceeds/.test(error.message)) {
      return { fileId, ok: false, code: 'too_large', failure: { code: 'too_large', maxSize: URL_FETCH_MAX_BYTES } };
    }
    if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
      console.warn('[drive-import] Drive timed out');
      return { fileId, ok: false, code: 'fetch_timeout', failure: { code: 'fetch_timeout' } };
    }
    console.warn(`[drive-import] failed: ${error instanceof Error ? error.name : 'error'}`);
    return { fileId, ok: false, code: 'fetch_failed', failure: { code: 'fetch_failed' } };
  }
}

/**
 * Download the picked files with the user's `drive.file` token and add each
 * to the library, in order, each failing alone. The caller has checked the
 * workspace is the user's.
 */
export async function importDriveFiles(input: {
  workspaceId: string;
  userId: string;
  accessToken: string;
  fileIds: string[];
}): Promise<DriveImportResult[]> {
  const results: DriveImportResult[] = [];
  for (const fileId of input.fileIds) {
    results.push(await importOne({ ...input, fileId }));
    // A storage limit stops the rest: each would be refused the same way.
    const last = results[results.length - 1];
    if (!last.ok && last.code === 'storage_limit_reached') break;
    // An expired or foreign token fails every file the same way.
    if (!last.ok && last.code === 'drive_token_invalid') break;
  }
  return results;
}
