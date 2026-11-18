import type { IngestFailure, IngestFailureCode } from '@/lib/media/ingest-url';
import type { DesignTool, DriveWithheldReason, ShareProvider } from '@/lib/media/share-links';

/**
 * Why `POST /api/v1/media` `{url}` did not store a file, in the API's words.
 *
 * The codes are the agent's (`UrlUploadFailure`, the `code` MCP
 * `add_media(url=…)` returns), so a caller on either surface branches on the
 * same names. All but two are about the link: a 400 with `param: 'url'`.
 * `private_link` and `folder_link` are a drive share link (`share-links.ts`),
 * `design_link` a Canva or InVideo page.
 * `storage_failed` is ours: a 500, already reported. `storage_limit_reached`
 * is the owner's plan: a 402, its message from the refusal.
 */

const MB = (n: number) => `${Math.round(n / (1024 * 1024))} MB`;

/** What `private_link` says, per drive: whose sharing setting to change, and to what. */
const PRIVATE_LINK_MESSAGES: Record<ShareProvider, string> = {
  google_docs:
    "Google did not hand over the document: it is private, deleted, or the link is wrong. In Share, set General access to 'Anyone with the link' and send the link again.",
  google_drive:
    "Google Drive did not hand over the file: it is private, deleted, or the link is wrong. In Share, set General access to 'Anyone with the link' and send the link again.",
  dropbox:
    "Dropbox did not hand over the file: it is private, deleted, or the link is wrong. In Share, set the link to 'Anyone with this link can view' and send it again.",
  onedrive:
    "OneDrive did not hand over the file: it is private, deleted, or the link is wrong. In Share, choose 'Anyone with the link can view' and send the new link.",
};

/** A Google Drive `private_link` whose answer said why (`driveWithheldReason`). */
const DRIVE_REASON_MESSAGES: Record<DriveWithheldReason, string> = {
  restricted:
    "Google Drive asked for a sign-in instead of handing over the file: its General access is Restricted (links copied from the Drive app start that way). In Drive, open Share, set General access to 'Anyone with the link' and send the same link again; sharing the folder that way covers every file in it.",
  not_found: 'Google Drive says this file does not exist: it was deleted, or the link is mistyped.',
  quota_exceeded:
    'Google Drive is holding back downloads of this file for now: too many people downloaded it in the last day. Its sharing is fine; try again later, or upload the file with `upload`.',
};

const DESIGN_TOOL_NAMES: Record<DesignTool, string> = { canva: 'Canva', invideo: 'InVideo' };

const ANSWERS: Record<IngestFailureCode, { status: 400 | 402 | 500; code: string; message: (f: IngestFailure) => string }> = {
  remote_http_error: {
    status: 400,
    code: 'remote_http_error',
    message: (f) => `The host answered HTTP ${f.status ?? '?'} instead of the file. Send a direct, public link to it.`,
  },
  not_a_file: {
    status: 400,
    code: 'not_a_file',
    message: () => 'That link is a web page, not a file. Send a direct link to the image, video or PDF itself.',
  },
  unsupported_type: {
    status: 400,
    code: 'unsupported_type',
    message: () => 'The file is not a supported type. Supported: PNG, JPEG, GIF, WebP, AVIF, MP4, MOV, WebM and PDF (not SVG or HEIC).',
  },
  too_large: {
    status: 400,
    code: 'too_large',
    message: (f) =>
      `The file is too large to fetch from a link${f.maxSize ? `: the limit is ${MB(f.maxSize)} for this type` : ''}. Upload a larger video or PDF with \`upload\` instead.`,
  },
  empty_file: {
    status: 400,
    code: 'empty_file',
    message: () => 'The link returned an empty or truncated file.',
  },
  blocked_url: {
    status: 400,
    code: 'blocked_url',
    message: () => 'That URL is not a public internet address on the default port, so it cannot be fetched.',
  },
  fetch_timeout: {
    status: 400,
    code: 'fetch_timeout',
    message: () => 'The host took longer than 60 seconds to send the file. Try again.',
  },
  fetch_failed: {
    status: 400,
    code: 'fetch_failed',
    message: () => 'Could not connect to that host (DNS, TLS or connection error).',
  },
  private_link: {
    status: 400,
    code: 'private_link',
    message: (f) =>
      (f.provider ?? 'google_drive') === 'google_drive' && f.reason
        ? DRIVE_REASON_MESSAGES[f.reason]
        : PRIVATE_LINK_MESSAGES[(f.provider as ShareProvider | undefined) ?? 'google_drive'],
  },
  folder_link: {
    status: 400,
    code: 'folder_link',
    message: () => "That link is a folder, not a file. Open the file in the folder, copy its own share link and send that.",
  },
  design_link: {
    status: 400,
    code: 'design_link',
    message: (f) =>
      `That is a ${DESIGN_TOOL_NAMES[(f.provider as DesignTool | undefined) ?? 'canva'] ?? 'design tool'} page, not a file. Download or export the file from it, then upload that file (\`upload\`).`,
  },
  storage_failed: {
    status: 500,
    code: 'storage_failed',
    message: () => 'The file downloaded but could not be stored. Try again.',
  },
  storage_limit_reached: {
    status: 402,
    code: 'storage_limit_reached',
    message: (f) => f.refusal?.message ?? "The file would take the workspace owner's media storage past their plan's limit.",
  },
};

export function ingestFailureAnswer(failure: IngestFailure): { status: 400 | 402 | 500; code: string; message: string } {
  const answer = ANSWERS[failure.code];
  return { status: answer.status, code: answer.code, message: answer.message(failure) };
}
