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
 *   front of a large video.
 * - **Google Docs / Slides**: their PDF export, which LinkedIn posts as a
 *   document carousel. Sheets and Forms have no file we post.
 * - **Dropbox file** (`/s/…`, `/scl/fi/…`): the same link with `dl=1`.
 * - **A folder** on either is refused as `folder_link`: it holds many files and
 *   the link names none of them.
 *
 * Only these exact hosts are rewritten, and the result is fetched through the
 * same SSRF-safe path as any other link.
 */

export type ShareProvider = 'google_drive' | 'google_docs' | 'dropbox';

export type ResolvedShareLink =
  | { provider: ShareProvider; fetchUrl: string }
  | { provider: ShareProvider; refusal: 'folder_link' };

/** A Drive file or Docs id: letters, digits, `-` and `_`. */
const ID = /^[A-Za-z0-9_-]{10,}$/;

const driveDownload = (id: string) =>
  `https://drive.usercontent.google.com/download?id=${encodeURIComponent(id)}&export=download&confirm=t`;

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

  if (host === 'drive.google.com') {
    if (segments[0] === 'drive' && segments.includes('folders')) return { provider: 'google_drive', refusal: 'folder_link' };
    if (segments[0] === 'file' && segments[1] === 'd' && ID.test(segments[2] ?? '')) {
      return { provider: 'google_drive', fetchUrl: driveDownload(segments[2]) };
    }
    if ((segments[0] === 'open' || segments[0] === 'uc') && queryId && ID.test(queryId)) {
      return { provider: 'google_drive', fetchUrl: driveDownload(queryId) };
    }
    return null;
  }
  if (host === 'drive.usercontent.google.com') {
    if (segments[0] === 'download' && queryId && ID.test(queryId)) {
      return { provider: 'google_drive', fetchUrl: driveDownload(queryId) };
    }
    return null;
  }
  if (host === 'docs.google.com') {
    if (segments[0] === 'uc' && queryId && ID.test(queryId)) {
      return { provider: 'google_drive', fetchUrl: driveDownload(queryId) };
    }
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

/** The address that serves the file behind a drive share link; null for any other link. */
export function resolveShareLink(raw: string): ResolvedShareLink | null {
  const url = parse(raw);
  if (!url) return null;
  return resolveGoogle(url) ?? resolveDropbox(url);
}

/**
 * Did Google withhold the file? A private, deleted or quota-limited Drive file
 * answers 401/403/404, a sign-in page on `accounts.google.com`, or an HTML page
 * where the file should be.
 */
export function googleWithheldFile(input: { status: number; finalUrl: string; html: boolean }): boolean {
  if ([401, 403, 404].includes(input.status)) return true;
  try {
    if (new URL(input.finalUrl).hostname.toLowerCase() === 'accounts.google.com') return true;
  } catch {
    // error-reporting: log-only — an unparseable final URL decides nothing.
  }
  return input.status === 200 && input.html;
}

/**
 * The file name a `Content-Disposition` header gives (Drive and Dropbox both
 * send one), preferring the RFC 5987 `filename*`. Null when there is none.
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
