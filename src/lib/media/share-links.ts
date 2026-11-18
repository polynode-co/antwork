/**
 * Share links from cloud drives, turned into the address that serves the file.
 *
 * People keep their photos and videos in Google Drive or Dropbox, so the link
 * they paste is a share page, not a file: `drive.google.com/file/d/<id>/view`
 * answers HTML, and `ingestUrl` would refuse it as `not_a_file`. An agent's
 * `add_media` call with a Drive link failed whenever the link was a share page
 * or a large video.
 * People sent `add_media` calls with Drive links, and the ones that were
 *
 * - **Google Drive file** (`/file/d/<id>`, `open?id=`, `uc?id=`,
 *   `drive.usercontent.google.com/download?id=`): fetched from
 *   `drive.usercontent.google.com/download?id=<id>&export=download&confirm=t`.
 *   `confirm=t` skips the "can't scan this file for viruses" page Drive puts in
 *   front of a large video; when Drive still answers that page, its form's
 *   download is followed (`driveConfirmDownloadUrl`). A link's `resourcekey`
 *   is kept. `thumbnail?id=` and the old `docs.google.com/file/d/<id>` are
 *   the same file.
 * - **Google Docs / Slides**: their PDF export, which LinkedIn posts as a
 *   document carousel. Sheets and Forms have no file we post.
 * - **Dropbox file** (`/s/…`, `/scl/fi/…`): the same link with `dl=1`.
 * - **OneDrive file**: a personal link (`1drv.ms/…`, `onedrive.live.com/…`)
 *   through OneDrive's shares API (`api.onedrive.com/v1.0/shares/u!<link as
 *   base64url>/root/content`), which serves an "Anyone with the link" file
 *   without a sign-in; a work or school link (`*.sharepoint.com/:i:/…`) with
 *   `download=1`. Fetched as given, these answer 401/403 or a web page.
 * - **A folder** on any of them is refused as `folder_link`: it holds many
 *   files and the link names none of them.
 *
 * Only these exact hosts are rewritten, and the result is fetched through the
 * same SSRF-safe path as any other link.
 */

export type ShareProvider = 'google_drive' | 'google_docs' | 'dropbox' | 'onedrive';

export type ResolvedShareLink =
  | { provider: ShareProvider; fetchUrl: string }
  | { provider: ShareProvider; refusal: 'folder_link' };

/** A Drive file or Docs id: letters, digits, `-` and `_`. */
const ID = /^[A-Za-z0-9_-]{10,}$/;

/**
 * A file shared before Google's 2021 link-security update needs its link's
 * `resourcekey` to be served to anyone who has not opened it before, so the
 * key travels with the id.
 */
const driveDownload = (id: string, resourceKey: string | null = null) =>
  `https://drive.usercontent.google.com/download?id=${encodeURIComponent(id)}&export=download&confirm=t` +
  (resourceKey && RESOURCE_KEY.test(resourceKey) ? `&resourcekey=${encodeURIComponent(resourceKey)}` : '');

/** A Drive `resourcekey`: `0-` and a short token. */
const RESOURCE_KEY = /^[A-Za-z0-9_-]{4,100}$/;

function parse(raw: string): URL | null {
  try {
    const url = new URL(raw.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null;
  } catch {
    // error-reporting: log-only — not a URL, so not a share link; the fetch refuses it.
    return null;
  }
}

function resolveGoogle(url: URL): ResolvedShareLink | null {
  const host = url.hostname.toLowerCase();
  const segments = url.pathname.split('/').filter(Boolean);
  // `/u/1/…` (a second signed-in Google account) prefixes the same paths.
  if (segments[0] === 'u' && /^\d+$/.test(segments[1] ?? '')) segments.splice(0, 2);
  const queryId = url.searchParams.get('id');
  const resourceKey = url.searchParams.get('resourcekey');
  const file = (id: string): ResolvedShareLink => ({ provider: 'google_drive', fetchUrl: driveDownload(id, resourceKey) });

  if (host === 'drive.google.com') {
    if (segments[0] === 'drive' && segments.includes('folders')) return { provider: 'google_drive', refusal: 'folder_link' };
    if (segments[0] === 'file' && segments[1] === 'd' && ID.test(segments[2] ?? '')) return file(segments[2]);
    // `open?id=`, `uc?id=`, and `thumbnail?id=` (an image's preview link, whose file is the image).
    if ((segments[0] === 'open' || segments[0] === 'uc' || segments[0] === 'thumbnail') && queryId && ID.test(queryId)) {
      return file(queryId);
    }
    return null;
  }
  if (host === 'drive.usercontent.google.com') {
    if (segments[0] === 'download' && queryId && ID.test(queryId)) return file(queryId);
    return null;
  }
  if (host === 'docs.google.com') {
    if (segments[0] === 'uc' && queryId && ID.test(queryId)) return file(queryId);
    // The pre-2014 spelling of a Drive file link, still in old documents.
    if (segments[0] === 'file' && segments[1] === 'd' && ID.test(segments[2] ?? '')) return file(segments[2]);
    const [kind, d, id] = segments;
    if (d !== 'd' || !ID.test(id ?? '')) return null;
    if (kind === 'document') return { provider: 'google_docs', fetchUrl: `https://docs.google.com/document/d/${id}/export?format=pdf` };
    if (kind === 'presentation') return { provider: 'google_docs', fetchUrl: `https://docs.google.com/presentation/d/${id}/export/pdf` };
    return null;
  }
  return null;
}

function resolveDropbox(url: URL): ResolvedShareLink | null {
  const host = url.hostname.toLowerCase();
  if (host !== 'dropbox.com' && host !== 'www.dropbox.com') return null;
  const segments = url.pathname.split('/').filter(Boolean);
  if (segments[0] === 'sh' || (segments[0] === 'scl' && segments[1] === 'fo')) {
    return { provider: 'dropbox', refusal: 'folder_link' };
  }
  if (segments[0] !== 's' && !(segments[0] === 'scl' && segments[1] === 'fi')) return null;
  const fetchUrl = new URL(url.toString());
  fetchUrl.protocol = 'https:';
  fetchUrl.searchParams.delete('raw');
  fetchUrl.searchParams.set('dl', '1');
  return { provider: 'dropbox', fetchUrl: fetchUrl.toString() };
}

/** `u!` + the link as unpadded base64url: how OneDrive's shares API names a sharing link. */
export function oneDriveShareToken(link: string): string {
  return `u!${Buffer.from(link, 'utf8').toString('base64url')}`;
}

function resolveOneDrive(url: URL): ResolvedShareLink | null {
  const host = url.hostname.toLowerCase();
  const segments = url.pathname.split('/').filter(Boolean);
  if (host === '1drv.ms' || host === 'onedrive.live.com') {
    // `1drv.ms/f/…` is a folder; `onedrive.live.com/?id=…` without a file is the app.
    if (host === '1drv.ms' && segments[0] === 'f') return { provider: 'onedrive', refusal: 'folder_link' };
    if (host === '1drv.ms' && segments.length < 2) return null;
    if (host === 'onedrive.live.com' && !url.searchParams.get('resid') && !url.searchParams.get('redeem') && !url.searchParams.get('cid')) {
      return null;
    }
    const link = new URL(url.toString());
    link.protocol = 'https:';
    return { provider: 'onedrive', fetchUrl: `https://api.onedrive.com/v1.0/shares/${oneDriveShareToken(link.toString())}/root/content` };
  }
  // Work or school: `<tenant>.sharepoint.com/:<kind>:/…` (`:f:` a folder).
  if (host.endsWith('.sharepoint.com')) {
    const kind = /^:([a-z]):$/.exec(segments[0] ?? '')?.[1];
    if (!kind) return null;
    if (kind === 'f') return { provider: 'onedrive', refusal: 'folder_link' };
    const fetchUrl = new URL(url.toString());
    fetchUrl.protocol = 'https:';
    fetchUrl.searchParams.set('download', '1');
    return { provider: 'onedrive', fetchUrl: fetchUrl.toString() };
  }
  return null;
}

/** The address that serves the file behind a drive share link; null for any other link. */
export function resolveShareLink(raw: string): ResolvedShareLink | null {
  const url = parse(raw);
  if (!url) return null;
  return resolveGoogle(url) ?? resolveDropbox(url) ?? resolveOneDrive(url);
}

/**
 * The Drive file id behind a Google Drive file link (`/file/d/<id>/view`,
 * `open?id=`, `uc?id=`, `drive.usercontent.google.com/download?id=`), or null.
 * One file has many link spellings; its id is what the library keys a stored
 * copy on, so a file picked from Google Drive (`drive-import.ts`) answers a
 * later `add_media(url=<its share link>)` without another fetch.
 */
export function driveFileId(raw: string): string | null {
  const url = parse(raw);
  if (!url) return null;
  const resolved = resolveGoogle(url);
  if (!resolved || resolved.provider !== 'google_drive' || !('fetchUrl' in resolved)) return null;
  return new URL(resolved.fetchUrl).searchParams.get('id');
}

/**
 * The folder id of a Google Drive folder link (`/drive/folders/<id>`,
 * `/drive/u/0/folders/<id>`, `/drive/mobile/folders/<id>`), or null. A public
 * one is listed by `listPublicDriveFolder` (`drive-folder.ts`).
 */
export function driveFolderId(raw: string): string | null {
  const url = parse(raw);
  if (!url || url.hostname.toLowerCase() !== 'drive.google.com') return null;
  const segments = url.pathname.split('/').filter(Boolean);
  if (segments[0] !== 'drive') return null;
  const at = segments.indexOf('folders');
  const id = at > 0 ? segments[at + 1] : undefined;
  return id && ID.test(id) ? id : null;
}

/** The one link spelling a Drive file is keyed on (`driveFileId`). */
export const driveFileLink = (id: string): string => `https://drive.google.com/file/d/${id}/view`;

/** A design tool whose links open its editor or player, never the file. */
export type DesignTool = 'canva' | 'invideo';

/**
 * Hosts that serve a design tool's own pages. A Canva design or share link
 * (`canva.com/design/…`, `canva.com/d/…`, `canva.link/…`) and an InVideo
 * project or watch page answer 403 or HTML when sent to `add_media`. Their
 * exported files live on other hosts
 * (`export-download.canva.com`, a CDN), which are fetched as any link is.
 */
const DESIGN_TOOL_HOSTS: Record<string, DesignTool> = {
  'canva.com': 'canva',
  'www.canva.com': 'canva',
  'canva.link': 'canva',
  'invideo.io': 'invideo',
  'www.invideo.io': 'invideo',
  'ai.invideo.io': 'invideo',
};

/** The design tool whose page this link is, or null. Refused as `design_link` before any fetch. */
export function designToolLink(raw: string): DesignTool | null {
  const url = parse(raw);
  return url ? DESIGN_TOOL_HOSTS[url.hostname.toLowerCase()] ?? null : null;
}

/** Where each drive sends a visitor who must sign in to see the file. */
const SIGN_IN_HOSTS = new Set(['accounts.google.com', 'login.live.com', 'login.microsoftonline.com']);

/**
 * Did the drive withhold the file? A private, deleted or quota-limited file
 * answers 401/403/404, a sign-in page (`accounts.google.com`,
 * `login.live.com`, `login.microsoftonline.com`), or an HTML page where the
 * file should be. OneDrive's shares API answers a link it will not serve with
 * a 400 or 500 JSON error instead.
 */
/** Why Google Drive withheld a file, when its answer says. */
export type DriveWithheldReason = 'restricted' | 'not_found' | 'quota_exceeded';

/**
 * Why Drive withheld the file (`#3046`). A redirect to `accounts.google.com`
 * means the file's General access is Restricted (links copied from the Drive
 * app start that way). A 404 is a deleted or mistyped file. A 200 page
 * saying too many people downloaded the file is Drive's daily download quota:
 * the sharing is fine, and later works.
 */
export function driveWithheldReason(input: { status: number; finalUrl: string; body: Buffer }): DriveWithheldReason | undefined {
  if (input.status === 404) return 'not_found';
  let host = '';
  try {
    host = new URL(input.finalUrl).hostname.toLowerCase();
  } catch {
    // error-reporting: log-only — an unparseable final URL decides nothing.
  }
  if (host === 'accounts.google.com' || input.status === 401 || input.status === 403) return 'restricted';
  const page = input.body.subarray(0, 64 * 1024).toString('utf8');
  if (/quota exceeded|too many users have viewed or downloaded/i.test(page)) return 'quota_exceeded';
  return undefined;
}

/**
 * The download behind Drive's "can't scan this file for viruses" page, or
 * null. `confirm=t` skips that page for most large files, but Drive can still
 * answer it with a form that carries a one-time `uuid`; submitting the form's
 * hidden fields to its action serves the file. Only a form posting to
 * `drive.usercontent.google.com/download` is followed.
 */
export function driveConfirmDownloadUrl(body: Buffer): string | null {
  const page = body.subarray(0, 64 * 1024).toString('utf8');
  const form = /<form[^>]*id="download-form"[^>]*>([\s\S]*?)<\/form>/i.exec(page);
  if (!form) return null;
  const action = /action="([^"]+)"/i.exec(form[0])?.[1]?.replace(/&amp;/g, '&');
  let target: URL;
  try {
    target = new URL(action ?? '');
  } catch {
    // error-reporting: log-only — a form without a usable action is not followed.
    return null;
  }
  if (target.protocol !== 'https:' || target.hostname !== 'drive.usercontent.google.com' || target.pathname !== '/download') return null;
  for (const input of form[1].matchAll(/<input[^>]*>/gi)) {
    const name = /name="([^"]+)"/i.exec(input[0])?.[1];
    const value = /value="([^"]*)"/i.exec(input[0])?.[1];
    if (name && value !== undefined && /^[A-Za-z_]{1,20}$/.test(name)) target.searchParams.set(name, value.replace(/&amp;/g, '&'));
  }
  const id = target.searchParams.get('id');
  return id && ID.test(id) ? target.toString() : null;
}

export function driveWithheldFile(
  provider: ShareProvider,
  input: { status: number; finalUrl: string; html: boolean }
): boolean {
  if ([401, 403, 404].includes(input.status)) return true;
  if (provider === 'onedrive' && input.status !== 200) return true;
  try {
    if (SIGN_IN_HOSTS.has(new URL(input.finalUrl).hostname.toLowerCase())) return true;
  } catch {
    // error-reporting: log-only — an unparseable final URL decides nothing.
  }
  return input.status === 200 && input.html;
}

/**
 * The file name a `Content-Disposition` header gives (Drive, Dropbox and
 * OneDrive send one), preferring the RFC 5987 `filename*`. Null when there is none.
 */
export function filenameFromContentDisposition(header: string | null | undefined): string | null {
  if (!header) return null;
  const extended = /filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/.exec(header);
  let name: string | null = null;
  if (extended) {
    try {
      name = decodeURIComponent(extended[1].trim());
    } catch {
      // error-reporting: log-only — a malformed escape falls back to `filename=`.
      name = null;
    }
  }
  if (!name) {
    const plain = /filename\s*=\s*"([^"]*)"|filename\s*=\s*([^;]+)/.exec(header);
    name = plain ? (plain[1] ?? plain[2] ?? '').trim() : null;
  }
  const base = name?.split(/[\\/]/).pop()?.trim();
  return base ? base.slice(0, 200) : null;
}
