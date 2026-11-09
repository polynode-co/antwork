/**
 * `add_media(fit="crop" | "pad")`: every image on a post that its platform
 * refuses for its aspect ratio is replaced, in place, by a copy fitted to the
 * nearest ratio the platform takes (`fitImage`). The copy is a new library
 * item; the original stays in the library and on any other post.
 *
 * `addUrls` are files this call adds (library files already stored by the
 * agent): they are appended first, as `add_media` appends, and fitted with
 * the rest. A scheduled post's list is written through `attachMedia`
 * (replace), so it passes the same dispatch guards as any other edit.
 *
 * Only images, only on a platform with a ratio rule (`imageRatioRange`:
 * Instagram feed posts; a story takes any ratio). Videos are never touched.
 * A file outside the workspace's storage, one that cannot be decoded, or a
 * full storage plan leaves that image as it was, and `fitNotes` says why.
 */

import type { DocumentData } from 'firebase-admin/firestore';
import rules from '@/lib/platforms/common/platform-rules.json';
import { getAdminDb, getAdminStorage } from '@/lib/firebase-admin';
import { isDocumentId } from '@/lib/firestore-ids';
import { fitImage, type FitMode } from '@/lib/media/fit-image';
import { storeBytes } from '@/lib/media/ingest-url';
import { registerMedia } from '@/lib/media/library';
import { classifyMedia, getMediaTypesByUrl, unquote } from '@/lib/media/media-types';
import { checkMediaStorage } from '@/lib/media/storage-limit';
import { imageRatioRange, type ImageRatioRange } from '@/lib/platforms/common/media-file-rules';
import { publishTypeFor } from '@/lib/platforms/common/media-specs';
import { reportServerError } from '@/lib/server-error-reporting';
import { attachMedia, isWorkspaceStorageUrl, type AttachMediaResult } from './attach-media';

const IMAGE_MAX_BYTES: number = rules.uploadLimits.imageBytes;
/** Images fitted at once: each is a download, a sharp pass and an upload, under the host's 25 s. */
const CONCURRENCY = 4;

export interface FittedFile {
  postId: string;
  /** The image it replaces on the post. */
  from: string;
  url: string;
  mediaId: string;
  width: number;
  height: number;
}

export interface FitNote {
  postId: string;
  url?: string;
  reason: 'no_ratio_rule' | 'not_in_storage' | 'unreadable' | 'storage_limit_reached' | 'store_failed';
  message: string;
}

export interface FitPostMediaResult extends AttachMediaResult {
  fitted: FittedFile[];
  fitNotes: FitNote[];
}

export type FitPostMediaOutcome = ({ ok: true } & FitPostMediaResult) | { ok: false; refusal: Record<string, unknown> };

type Fit = { url: string; mediaId: string; width: number; height: number } | Omit<FitNote, 'postId' | 'url'>;

function storedMediaUrls(data: DocumentData): string[] {
  const urls = (data.content as { mediaUrls?: unknown } | undefined)?.mediaUrls;
  return (Array.isArray(urls) ? urls : []).filter((u): u is string => typeof u === 'string' && u.length > 0);
}

/** The object path of a Firebase Storage download URL, or null. */
function storagePath(url: string): string | null {
  const match = url.match(/\/o\/([^?#]+)/);
  return match ? unquote(match[1]) : null;
}

/** `name.jpg` → `name`, for the fitted copy's library name. */
function baseName(path: string): string {
  const file = path.split('/').pop() || 'image';
  return file.replace(/\.[A-Za-z0-9]{2,5}$/, '');
}

async function fitOne(
  input: { workspaceId: string; actorId: string; mode: FitMode },
  url: string,
  range: ImageRatioRange
): Promise<Fit | null> {
  const path = isWorkspaceStorageUrl(url, input.workspaceId) ? storagePath(url) : null;
  if (!path) {
    return { reason: 'not_in_storage', message: 'This image is not stored in this workspace, so it was left as it was.' };
  }
  let fitted: Awaited<ReturnType<typeof fitImage>>;
  try {
    const file = getAdminStorage().bucket().file(path);
    const [metadata] = await file.getMetadata();
    if (Number(metadata.size ?? 0) > IMAGE_MAX_BYTES) {
      return { reason: 'unreadable', message: 'This image is over the 10 MB image limit, so it was left as it was.' };
    }
    const [data] = await file.download();
    fitted = await fitImage(data, range, input.mode);
  } catch (error) {
    // error-reporting: log-only — a file sharp cannot decode (or that is gone)
    // stays as it was; the platform's own check still answers at publish.
    console.warn('[fit-post-media] could not read an image:', error instanceof Error ? error.message : error);
    return { reason: 'unreadable', message: 'This image could not be read, so it was left as it was.' };
  }
  if (!fitted) return null;

  const storage = await checkMediaStorage({ workspaceId: input.workspaceId, actorId: input.actorId, incomingBytes: fitted.data.length });
  if (!storage.ok) {
    // error-reporting: log-only — the owner's plan, answered with a code.
    return { reason: 'storage_limit_reached', message: storage.refusal.userMessage };
  }
  try {
    const stored = await storeBytes(input.workspaceId, fitted.data, fitted.mimeType, `fit-${input.mode}`);
    const label = `${input.mode === 'crop' ? 'cropped' : 'padded'} to ${range.label}`;
    const mediaId = await registerMedia({
      workspaceId: input.workspaceId,
      userId: input.actorId,
      url: stored,
      name: `${baseName(path)} (${label}).jpg`,
      type: 'image',
      size: fitted.data.length,
    });
    return { url: stored, mediaId, width: fitted.width, height: fitted.height };
  } catch (error) {
    await reportServerError(error, 'media.fit_store', { distinctId: input.actorId, workspaceId: input.workspaceId });
    return { reason: 'store_failed', message: 'The fitted copy could not be saved, so the image was left as it was. Try again.' };
  }
}

/** Run `fn` over `items`, `CONCURRENCY` at a time. */
async function mapLimited<T, R>(items: T[], fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    })
  );
  return out;
}

export interface FitMediaListResult {
  /** `urls` with each fitted image swapped for its copy, in the same order. */
  list: string[];
  fitted: Array<Omit<FittedFile, 'postId'>>;
  fitNotes: Array<Omit<FitNote, 'postId'>>;
}

/**
 * Fit every image in `urls` that `range` refuses, storing each copy in the
 * library; videos and images already inside the range pass through. Writes no
 * post: `fitPostMedia` attaches the list, and the composer (the
 * `/api/workspace/[workspaceId]/media/fit` route) swaps it into its own state,
 * which its draft save then writes.
 *
 * `fits` shares one fitted copy per file, rule and mode across calls.
 */
export async function fitMediaList(
  input: { workspaceId: string; actorId: string; mode: FitMode },
  urls: string[],
  range: ImageRatioRange,
  fits: Map<string, Promise<Fit | null>> = new Map()
): Promise<FitMediaListResult> {
  const unknown = urls.filter((u) => classifyMedia(u) === null);
  const knownTypes = unknown.length ? await getMediaTypesByUrl(input.workspaceId, unknown) : new Map<string, string>();
  const images = urls.filter((u) => classifyMedia(u, knownTypes) === 'image');

  const answers = await mapLimited(images, (url) => {
    const key = `${url}\n${range.label}\n${input.mode}`;
    if (!fits.has(key)) fits.set(key, fitOne(input, url, range));
    return fits.get(key)!;
  });
  const replaced = new Map<string, string>();
  const out: FitMediaListResult = { list: [], fitted: [], fitNotes: [] };
  images.forEach((url, i) => {
    const fit = answers[i];
    if (!fit) return;
    if ('reason' in fit) {
      out.fitNotes.push({ url, ...fit });
      return;
    }
    replaced.set(url, fit.url);
    out.fitted.push({ from: url, url: fit.url, mediaId: fit.mediaId, width: fit.width, height: fit.height });
  });
  out.list = urls.map((u) => replaced.get(u) ?? u);
  return out;
}

function merge(into: FitPostMediaResult, from: AttachMediaResult) {
  into.attached.push(...from.attached);
  into.notAttached.push(...from.notAttached);
  Object.assign(into.publishBlockers, from.publishBlockers);
  if (from.originalityWarning) into.originalityWarning = from.originalityWarning;
}

export async function fitPostMedia(input: {
  workspaceId: string;
  actorId: string;
  postIds: string[];
  mode: FitMode;
  addUrls?: string[];
}): Promise<FitPostMediaOutcome> {
  const { workspaceId, actorId, postIds, mode } = input;
  const addUrls = input.addUrls ?? [];
  const result: FitPostMediaResult = { attached: [], notAttached: [], publishBlockers: {}, fitted: [], fitNotes: [] };
  // One fitted copy per file and rule, however many posts share it.
  const fits = new Map<string, Promise<Fit | null>>();
  const db = getAdminDb();

  for (const postId of postIds) {
    const snap = isDocumentId(postId) ? await db.collection('posts').doc(postId).get() : null;
    const data = snap?.exists ? snap.data() : undefined;
    const platform = String(data?.platform ?? '');
    const usable = data && !data.deletedAt && data.workspaceId === workspaceId && data.status !== 'published';
    const range = usable
      ? imageRatioRange(platform, { instagramStory: publishTypeFor(data.platformMetadata, data.accountId) === 'story' })
      : null;

    if (!usable || !range) {
      // `attachMedia` answers a post it cannot write to (`post_not_found`,
      // `post_already_published`) and appends the new files to the rest.
      if (usable) {
        result.fitNotes.push({ postId, reason: 'no_ratio_rule', message: `${platform || 'This platform'} takes images of any aspect ratio here, so nothing was fitted.` });
      }
      if (addUrls.length || !usable) {
        const outcome = await attachMedia({ postIds: [postId], urls: addUrls, mode: 'append', actorId, workspaceId });
        if (!outcome.ok) return { ok: false, refusal: { ...outcome.refusal } };
        merge(result, outcome);
      }
      continue;
    }

    const current = storedMediaUrls(data);
    const resulting = [...current, ...addUrls.filter((u) => !current.includes(u))];
    const { list, fitted, fitNotes } = await fitMediaList({ workspaceId, actorId, mode }, resulting, range, fits);
    result.fitted.push(...fitted.map((f) => ({ postId, ...f })));
    result.fitNotes.push(...fitNotes.map((n) => ({ postId, ...n })));
    if (list.length === current.length && list.every((u, i) => u === current[i])) continue;
    const outcome = await attachMedia({ postIds: [postId], urls: list, mode: 'replace', actorId, workspaceId });
    if (!outcome.ok) return { ok: false, refusal: { ...outcome.refusal } };
    merge(result, outcome);
    // A refused list leaves the post as it was, so its copies did not go on it.
    if (outcome.notAttached.some((n) => n.postId === postId)) {
      result.fitted = result.fitted.filter((f) => f.postId !== postId);
    }
  }
  return { ok: true, ...result };
}
