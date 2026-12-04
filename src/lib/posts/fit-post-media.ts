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
 * Posts are handled side by side, as `attachMedia` handles each target
 * alone: a post refused does not hold back the rest. A whole-request refusal
 * (`media_not_in_library`) answers the call, the first in `postIds` order.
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
import { attachMedia, isWorkspaceStorageUrl, type AttachMediaOutcome, type AttachMediaResult } from './attach-media';

const IMAGE_MAX_BYTES: number = rules.uploadLimits.imageBytes;
/**
 * Images fitted at once, across every post of a call: each is a download, a
 * sharp pass and an upload, under the host's 25 s.
 */
const CONCURRENCY = 4;
/**
 * Posts handled at once. Each is a read, its fit and an `attachMedia` write
 * of a few Firestore and Storage round trips: one after another, 8 posts took
 * about 10 s, while the agent gives up on the call after 22 s (20 posts).
 */
const POST_CONCURRENCY = 8;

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

/** Run `fn` over `items`, `limit` at a time; the answers keep `items`' order. */
async function mapLimited<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    })
  );
  return out;
}

/** A gate letting `limit` tasks run at once; the rest wait their turn. */
function limiter(limit: number) {
  let active = 0;
  const waiting: Array<() => void> = [];
  return async <R>(fn: () => Promise<R>): Promise<R> => {
    if (active < limit) active++;
    // A finished task hands its slot straight to the next one waiting.
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await fn();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  };
}

/**
 * The fitted copies of one call: one per file, rule and mode, however many
 * posts share it, and at most `CONCURRENCY` fitted at once across them.
 */
interface FitCache {
  fits: Map<string, Promise<Fit | null>>;
  run: ReturnType<typeof limiter>;
}

const newFitCache = (): FitCache => ({ fits: new Map(), run: limiter(CONCURRENCY) });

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
 * `cache` shares one fitted copy per file, rule and mode across calls, and
 * the cap on images fitted at once.
 */
export async function fitMediaList(
  input: { workspaceId: string; actorId: string; mode: FitMode },
  urls: string[],
  range: ImageRatioRange,
  cache: FitCache = newFitCache()
): Promise<FitMediaListResult> {
  const unknown = urls.filter((u) => classifyMedia(u) === null);
  const knownTypes = unknown.length ? await getMediaTypesByUrl(input.workspaceId, unknown) : new Map<string, string>();
  const images = urls.filter((u) => classifyMedia(u, knownTypes) === 'image');

  const answers = await Promise.all(
    images.map((url) => {
      const key = `${url}\n${range.label}\n${input.mode}`;
      if (!cache.fits.has(key)) cache.fits.set(key, cache.run(() => fitOne(input, url, range)));
      return cache.fits.get(key)!;
    })
  );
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
  const cache = newFitCache();
  const db = getAdminDb();

  // Each post is read, fitted and written on its own, `POST_CONCURRENCY` at a
  // time; each write is `attachMedia`, so it passes the same dispatch guards
  // as a call for that post alone. The answers merge in `postIds` order.
  const perPost = await mapLimited(postIds, POST_CONCURRENCY, async (postId): Promise<PostFit> => {
    const out: PostFit = { fitted: [], fitNotes: [] };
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
        out.fitNotes.push({ postId, reason: 'no_ratio_rule', message: `${platform || 'This platform'} takes images of any aspect ratio here, so nothing was fitted.` });
      }
      if (addUrls.length || !usable) {
        out.outcome = await attachMedia({ postIds: [postId], urls: addUrls, mode: 'append', actorId, workspaceId });
      }
      return out;
    }

    const current = storedMediaUrls(data);
    const resulting = [...current, ...addUrls.filter((u) => !current.includes(u))];
    const { list, fitted, fitNotes } = await fitMediaList({ workspaceId, actorId, mode }, resulting, range, cache);
    out.fitted.push(...fitted.map((f) => ({ postId, ...f })));
    out.fitNotes.push(...fitNotes.map((n) => ({ postId, ...n })));
    if (list.length === current.length && list.every((u, i) => u === current[i])) return out;
    out.outcome = await attachMedia({ postIds: [postId], urls: list, mode: 'replace', actorId, workspaceId });
    // A refused list leaves the post as it was, so its copies did not go on it.
    if (out.outcome.ok && out.outcome.notAttached.some((n) => n.postId === postId)) out.fitted = [];
    return out;
  });

  for (const { fitted, fitNotes, outcome } of perPost) {
    if (outcome && !outcome.ok) return { ok: false, refusal: { ...outcome.refusal } };
    result.fitted.push(...fitted);
    result.fitNotes.push(...fitNotes);
    if (outcome) merge(result, outcome);
  }
  return { ok: true, ...result };
}

/** One post's share of a `fitPostMedia` answer. */
interface PostFit {
  fitted: FittedFile[];
  fitNotes: FitNote[];
  /** The write, when there was one. */
  outcome?: AttachMediaOutcome;
}
