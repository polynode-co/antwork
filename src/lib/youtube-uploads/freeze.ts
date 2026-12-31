import { canSignUrls, getAdminStorage } from '@/lib/firebase-admin';
import { firebaseDownloadUrl, storageObjectPathFromDownloadUrl } from '@/lib/media/storage-origin';
import { extractFirebaseStorageUrl } from '@/lib/platforms/common/media-specs';
import { FROZEN_PREFIX, type YouTubeUpload } from './types';

/**
 * The private copy an approval makes of the video and its cover, so what was
 * approved is what goes up even when the library file is changed or deleted.
 * Copied inside Storage: the bytes never pass through the app.
 */

/** The object behind a library or post link, or null for a file that is not in our Storage. */
export function storagePathOf(url: string): string | null {
  const direct = extractFirebaseStorageUrl(url);
  const path = direct ? storageObjectPathFromDownloadUrl(direct) : null;
  // A private copy is never the source of another one.
  return path && !path.startsWith(`${FROZEN_PREFIX}/`) ? path : null;
}

/** A cover is chosen by link, so it has to be one of this workspace's own files. */
export function isWorkspaceFile(workspaceId: string, path: string): boolean {
  return path.startsWith(`workspaces/${workspaceId}/media/`);
}

export const frozenFolder = (workspaceId: string, uploadId: string) => `${FROZEN_PREFIX}/${workspaceId}/${uploadId}/`;

/** The publisher reads a file by its download link; this one opens for the server only. */
export function frozenUrl(path: string): string {
  return firebaseDownloadUrl(getAdminStorage().bucket().name, path);
}

export class SourceFileGone extends Error {
  constructor() {
    super('The file is no longer in storage.');
    this.name = 'SourceFileGone';
  }
}

async function copyInto(folder: string, name: string, sourcePath: string): Promise<string> {
  const bucket = getAdminStorage().bucket();
  const extension = sourcePath.match(/\.[a-z0-9]{1,5}$/i)?.[0].toLowerCase() ?? '';
  const target = `${folder}${name}${extension}`;
  const source = bucket.file(sourcePath);
  const [exists] = await source.exists();
  if (!exists) throw new SourceFileGone();
  await source.copy(bucket.file(target));
  return target;
}

export async function freezeVideo(workspaceId: string, uploadId: string, sourcePath: string): Promise<string> {
  return copyInto(frozenFolder(workspaceId, uploadId), 'video', sourcePath);
}

/** A new name each time, so an edit that changes the cover never overwrites the one being sent. */
export async function freezeCover(workspaceId: string, uploadId: string, sourcePath: string): Promise<string> {
  return copyInto(frozenFolder(workspaceId, uploadId), `cover-${Date.now()}`, sourcePath);
}

/** Delete everything copied for one upload. Safe to run again. */
export async function deleteFrozen(workspaceId: string, uploadId: string): Promise<void> {
  await deleteFrozenUnder(frozenFolder(workspaceId, uploadId));
}

/** Delete every copy a workspace has. */
export async function deleteWorkspaceFrozen(workspaceId: string): Promise<void> {
  await deleteFrozenUnder(`${FROZEN_PREFIX}/${workspaceId}/`);
}

async function deleteFrozenUnder(prefix: string): Promise<void> {
  const [files] = await getAdminStorage().bucket().getFiles({ prefix });
  for (const file of files) await file.delete({ ignoreNotFound: true });
}


const PREVIEW_TTL_MS = 60 * 60 * 1000;

/** Short-lived links to the private copy for a reviewer. Null where the server cannot sign, or once the copy is gone. */
export async function previewLinks(upload: YouTubeUpload): Promise<{ previewUrl: string | null; coverUrl: string | null }> {
  const { frozen } = upload;
  if (!frozen || frozen.deletedAt || !(await canSignUrls())) return { previewUrl: null, coverUrl: null };
  const sign = async (path: string | null) =>
    path
      ? (await getAdminStorage().bucket().file(path).getSignedUrl({ version: 'v4', action: 'read', expires: Date.now() + PREVIEW_TTL_MS }))[0]
      : null;
  const [previewUrl, coverUrl] = await Promise.all([sign(frozen.videoPath), sign(frozen.coverPath)]);
  return { previewUrl, coverUrl };
}
