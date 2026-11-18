import { ssrfSafeFetch } from '@/lib/ssrf-safe-fetch';
import { driveFileLink } from './share-links';

/**
 * The files of a Google Drive folder shared as "Anyone with the link", for
 * `add_media(url=<folder link>)`: a carousel or a batch in one link instead
 * of one link per file. Listed with the Drive API and a server key
 * (`GOOGLE_DRIVE_API_KEY`, restricted to the Drive API; no user sign-in, so
 * only public folders). Each file then goes through `ingestUrl` as its own
 * Drive link, so the 24-hour reuse and every refusal are the single-link ones.
 *
 * Without the key, folder links stay refused as `folder_link`.
 */

/** The files one folder link adds: the agent's `urls` cap, a carousel. */
export const DRIVE_FOLDER_MAX_FILES = 10;

/** What the library stores (`classifyMediaBytes`); anything else in the folder is skipped. */
const MEDIA_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/avif',
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'application/pdf',
]);

const DRIVE_API = 'https://www.googleapis.com/drive/v3/files';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const TIMEOUT_MS = 15_000;
/** Pages read before giving up on a huge folder: 1,000 entries. */
const MAX_PAGES = 10;

export type DriveFolderListing =
  | { kind: 'disabled' }
  | {
      kind: 'listed';
      /** Each media file's Drive link, in name order ("slide 2" before "slide 10"), at most `DRIVE_FOLDER_MAX_FILES`. */
      links: string[];
      names: string[];
      /** Media files in the folder, all of them. */
      total: number;
    }
  | { kind: 'failure'; code: 'private_link' | 'empty_folder' | 'fetch_failed' | 'fetch_timeout' };

async function getJson(url: string): Promise<{ status: number; json: Record<string, unknown> | null }> {
  // The key rides in the query; no redirect is followed, so it goes nowhere else.
  const res = await ssrfSafeFetch(url, { maxBytes: 2 * 1024 * 1024, timeoutMs: TIMEOUT_MS, maxRedirects: 0 });
  let json: Record<string, unknown> | null = null;
  try {
    json = JSON.parse(res.body.toString('utf8')) as Record<string, unknown>;
  } catch {
    // error-reporting: log-only — a non-JSON answer is handled by the status check below.
    json = null;
  }
  return { status: res.status, json };
}

export async function listPublicDriveFolder(folderId: string): Promise<DriveFolderListing> {
  const key = process.env.GOOGLE_DRIVE_API_KEY;
  if (!key) return { kind: 'disabled' };
  const k = `key=${encodeURIComponent(key)}`;
  try {
    // A folder not shared publicly is not found with a key alone; listing its
    // children would answer an empty list instead, so ask for the folder first.
    const folder = await getJson(`${DRIVE_API}/${encodeURIComponent(folderId)}?fields=mimeType&supportsAllDrives=true&${k}`);
    if (folder.status === 403 || folder.status === 404 || (folder.status === 200 && folder.json?.mimeType !== FOLDER_MIME)) {
      // error-reporting: log-only — the user's sharing setting, answered with a code.
      console.warn(`[drive-folder] folder not readable (${folder.status})`);
      return { kind: 'failure', code: 'private_link' };
    }
    if (folder.status !== 200) {
      // error-reporting: log-only — Google's answer, returned as fetch_failed.
      console.warn(`[drive-folder] folder lookup ${folder.status}`);
      return { kind: 'failure', code: 'fetch_failed' };
    }

    const files: Array<{ id: string; name: string }> = [];
    let pageToken: string | null = null;
    for (let page = 0; page < MAX_PAGES; page++) {
      const q = encodeURIComponent(`'${folderId}' in parents and trashed = false`);
      const url =
        `${DRIVE_API}?q=${q}&fields=nextPageToken,files(id,name,mimeType)&pageSize=100` +
        `&supportsAllDrives=true&includeItemsFromAllDrives=true&${k}` +
        (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '');
      const res = await getJson(url);
      if (res.status !== 200 || !res.json) {
        // error-reporting: log-only — Google's answer, returned as fetch_failed.
        console.warn(`[drive-folder] list ${res.status}`);
        return { kind: 'failure', code: 'fetch_failed' };
      }
      for (const f of (res.json.files as Array<Record<string, unknown>> | undefined) ?? []) {
        if (typeof f.id === 'string' && typeof f.mimeType === 'string' && MEDIA_MIME_TYPES.has(f.mimeType)) {
          files.push({ id: f.id, name: typeof f.name === 'string' ? f.name : f.id });
        }
      }
      pageToken = typeof res.json.nextPageToken === 'string' ? res.json.nextPageToken : null;
      if (!pageToken) break;
    }
    if (files.length === 0) return { kind: 'failure', code: 'empty_folder' };
    files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
    const picked = files.slice(0, DRIVE_FOLDER_MAX_FILES);
    return {
      kind: 'listed',
      links: picked.map((f) => driveFileLink(f.id)),
      names: picked.map((f) => f.name),
      total: files.length,
    };
  } catch (error) {
    // error-reporting: log-only — Google's network or a slow answer, answered with its code.
    const timeout = error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError');
    console.warn(`[drive-folder] ${timeout ? 'timed out' : 'failed'}`);
    return { kind: 'failure', code: timeout ? 'fetch_timeout' : 'fetch_failed' };
  }
}
