/**
 * Put media on posts: append files to several, or set one post's exact list.
 *
 * One server-side writer for `content.mediaUrls`, behind the internal
 * `post-media` route the agent service calls for `attach_media`, the attach
 * step of `add_media`, and the upload ticket. A port of the Python it
 * replaces, kept to its exact output so the MCP results do not move:
 *
 * - `append` is `_attach_to_posts` + `append_media_to_post` (agent-service
 *   `server.py`, `firestore/posts.py`): an `arrayUnion`, so nothing already on
 *   a post is dropped and two uploads landing together cannot overwrite each
 *   other. Each target fails alone.
 * - `replace` is `attach_media` + `attach_media_to_post`: the post's list
 *   becomes exactly `urls`, in that order, and `[]` clears it. One post, the
 *   files must be ones Antwork holds (`_media_outside_workspace`), and an
 *   Instagram post hears when the account already sent the same file
 *   (`find_media_reuse_on_account`).
 *
 * `publishBlockers` is the platform's media rule on the post's resulting list.
 * A URL with no usable extension is classified by the library's recorded type,
 * as the draft and dispatch checks do (PR 0's bug 1, fixed for drafts in
 * #2023). Video lengths come from the library, or from the stored file when
 * it has none (`videoDurations`), for the `publishBlockers` notice.
 *
 * The web composer does not call this: `/api/posts/update` replaces the whole
 * `content` object (text, hashtags, tags and media together) under its own
 * published-platform rule, which is a different write.
 */

import { FieldValue, type DocumentData } from 'firebase-admin/firestore';
import { pythonIsoformat } from '@/lib/mcp/python-format';
import { getAdminDb, getAdminStorage } from '@/lib/firebase-admin';
import { classifyMedia, detectMediaTypeFromUrl, getMediaTypesByUrl, unquote } from '@/lib/media/media-types';
import { maxDurationSecondsFor, minDurationSecondsFor } from '@/lib/platforms/common/video-duration-check';
import { reportServerError } from '@/lib/server-error-reporting';
import { checkMediaForPublish, facebookReelProblem, mediaFileBlocker, storyVideoProblem, videoDurations } from './post-readiness';
import { publishTypeFor } from '@/lib/platforms/common/media-specs';
import { dispatchRefusal } from './dispatch-guards';
import { isDocumentId } from '@/lib/firestore-ids';
import { STORAGE_EMULATOR_ORIGIN, storageEmulatorOn } from '@/lib/media/storage-origin';
import type { AwaitingSendOutcome } from './awaiting-media';

type Json = Record<string, unknown>;

export type AttachMode = 'append' | 'replace';

export interface AttachMediaInput {
  postIds: string[];
  urls: string[];
  mode: AttachMode;
  /** The verified user the write is made for; stored as `updatedBy`. */
  actorId: string;
  workspaceId: string;
  /**
   * An id that is not a post may be an idea's (MCP only: the agent's
   * `post-media` route). Ideas have no REST surface yet, so the v1 routes
   * leave this off and answer `post_not_found`.
   */
  ideas?: boolean;
}

export interface NotAttached {
  postId: string;
  reason: 'post_not_found' | 'post_already_published' | 'attach_failed' | 'publish_blocked' | 'idea_refused';
  message: string;
  /**
   * `publish_blocked`: the dispatch guard's refusal (`{error, message, …}`).
   * The post is scheduled or awaiting approval, so a list it could not publish
   * with is refused instead of saved: it would fail at its time instead.
   */
  refusal?: Json;
}

export interface OriginalityWarning {
  message: string;
  reusedIn: Array<{ id: string; status: string; scheduledFor: string | null }>;
}

export interface AttachMediaResult {
  attached: string[];
  notAttached: NotAttached[];
  publishBlockers: Record<string, Json>;
  originalityWarning?: OriginalityWarning;
  /** The `attached` ids that are ideas, not posts (no platform, no publish check). */
  ideas?: string[];
  /**
   * Posts whose held ChatGPT send ran now that they have media
   * (`awaiting-media.ts`, #3555): sent, or not and why.
   */
  awaitingSend?: AwaitingSendOutcome[];
}

export interface MediaNotInLibrary {
  error: 'media_not_in_library';
  message: string;
  notInLibrary: string[];
}

/** A whole-request refusal, or what happened to each target. */
export type AttachMediaOutcome =
  | ({ ok: true } & AttachMediaResult)
  | { ok: false; refusal: MediaNotInLibrary };

const NOT_IN_LIBRARY_MESSAGE =
  "attach_media takes files already in this workspace's media library. " +
  "Any other link, another workspace's library file included, goes in with " +
  'add_media(url=...) first; list_media lists what is there.';

const ORIGINALITY_MESSAGE =
  'This media already went out on this Instagram account. ' +
  'Instagram shows reposted media to fewer people, so use a ' +
  'new image or video unless the repeat is intentional.';

const notFound = (postId: string): NotAttached => ({
  postId,
  reason: 'post_not_found',
  message: `Post ${postId} is not in this workspace.`,
});

const alreadyPublished = (postId: string): NotAttached => ({
  postId,
  reason: 'post_already_published',
  message: 'This post is already published; media cannot be added to it.',
});

const attachFailed = (postId: string): NotAttached => ({
  postId,
  reason: 'attach_failed',
  message: 'Saving the attachment failed. `add_media(media_urls=[...])` can retry it.',
});

/** Posts already committed to go out: their media must stay publishable. */
const COMMITTED_STATUSES = new Set(['scheduled', 'pending_approval']);

/**
 * What the AI should do instead of sending the same list again. On
 * 2026-11-07 one AI cleared a scheduled Instagram post's media to re-add it,
 * and repeated the empty list ten times (`media_required` each time).
 */
function publishBlockedNextStep(refusal: Json, resultingCount: number): string | null {
  if (typeof refusal.nextStep === 'string') return refusal.nextStep;
  if (refusal.error === 'media_required' && resultingCount === 0) {
    return (
      'attach_media sets the exact media list, so an empty list is refused here. To replace a file, ' +
      'pass the new file\'s library URL in this same call (add_media first if it is not in the library). ' +
      'Sending an empty list again returns this same answer.'
    );
  }
  return null;
}

const publishBlocked = (postId: string, refusal: Json, resultingCount: number): NotAttached => {
  const nextStep = publishBlockedNextStep(refusal, resultingCount);
  return {
    postId,
    reason: 'publish_blocked',
    message: `${String(refusal.message ?? 'The platform would refuse this post with these files.')} The post is already scheduled or awaiting approval, so nothing was changed: it keeps its current media.`,
    refusal: nextStep ? { ...refusal, nextStep } : refusal,
  };
};

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function storedMediaUrls(data: DocumentData): string[] {
  const urls = (data.content as { mediaUrls?: unknown } | undefined)?.mediaUrls;
  return (Array.isArray(urls) ? urls : []).filter((u): u is string => typeof u === 'string' && u.length > 0);
}

// ---------------------------------------------------------------------------
// Library-only check
// ---------------------------------------------------------------------------

/**
 * A Firebase Storage download URL for an object under this workspace.
 *
 * Port of `_is_workspace_storage_url`, parsed by hand the way Python's
 * `urlparse` reads it rather than with `new URL`: WHATWG parsing resolves
 * `/../` segments, so `.../o/workspaces/other/../<wid>/x` would pass here and
 * be refused there.
 */
export function isWorkspaceStorageUrl(mediaUrl: string, workspaceId: string): boolean {
  return workspaceStoragePath(mediaUrl, workspaceId) !== null;
}

/** The object path of a workspace storage URL (`workspaces/<wid>/...`), or null. */
function workspaceStoragePath(mediaUrl: string, workspaceId: string): string | null {
  if (typeof mediaUrl !== 'string' || !workspaceId) return null;
  // urlsplit: leading C0 controls and spaces go, tabs and newlines anywhere go.
  const url = mediaUrl.replace(/^[\x00-\x20]+/, '').replace(/[\t\r\n]/g, '');
  const schemeEnd = url.indexOf(':');
  // The local Storage emulator under `dev:emu` (`storage-origin.ts`).
  if (storageEmulatorOn() && url.startsWith(`${STORAGE_EMULATOR_ORIGIN}/`)) {
    const local = new URL(url);
    const marker = local.pathname.indexOf('/o/');
    const objectPath = marker === -1 ? '' : unquote(local.pathname.slice(marker + 3));
    return objectPath.startsWith(`workspaces/${workspaceId}/`) ? objectPath : null;
  }
  if (schemeEnd <= 0 || url.slice(0, schemeEnd).toLowerCase() !== 'https') return null;
  let rest = url.slice(schemeEnd + 1);
  if (!rest.startsWith('//')) return null;
  rest = rest.slice(2);

  const netlocEnd = rest.search(/[/?#]/);
  const netloc = netlocEnd === -1 ? rest : rest.slice(0, netlocEnd);
  // Python raises ValueError on an unbalanced bracket; the original answers False.
  if (netloc.includes('[') !== netloc.includes(']')) return null;
  const hostPort = netloc.slice(netloc.lastIndexOf('@') + 1);
  const host = hostPort.startsWith('[') ? hostPort.slice(1, hostPort.indexOf(']')) : hostPort.split(':')[0];
  if (host.toLowerCase() !== 'firebasestorage.googleapis.com') return null;

  let path = netlocEnd === -1 ? '' : rest.slice(netlocEnd);
  const pathEnd = path.search(/[?#]/);
  if (pathEnd !== -1) path = path.slice(0, pathEnd);
  // urlparse moves `;params` off the last segment.
  const semi = path.indexOf(';', Math.max(path.lastIndexOf('/'), 0));
  if (semi !== -1) path = path.slice(0, semi);

  const marker = path.indexOf('/o/');
  if (marker === -1) return null;
  const objectPath = unquote(path.slice(marker + 3));
  return objectPath.startsWith(`workspaces/${workspaceId}/`) ? objectPath : null;
}

/**
 * The workspace storage URLs whose object is not stored.
 *
 * A well-formed link to a file that is not there (deleted, or a mistyped
 * path) was saved on the draft and only found by the publisher's
 * `file.exists()` (prd 2026-11-29, #3601: an Instagram and an X post failed
 * with "no longer in your library"). Read from the default bucket, as the
 * publishers read it. A storage error accepts the URL: the publisher still
 * checks, and an outage should not refuse every draft.
 */
async function missingStorageObjects(workspaceId: string, urls: string[]): Promise<string[]> {
  if (!urls.length) return [];
  const missing = await Promise.all(
    urls.map(async (u) => {
      const path = workspaceStoragePath(u, workspaceId);
      if (!path) return null;
      try {
        const [exists] = await getAdminStorage().bucket().file(path).exists();
        return exists ? null : u;
      } catch (error) {
        // error-reporting: log-only — a best-effort read ahead of the
        // publisher's own check; failing open keeps drafts working.
        console.warn('[attach-media] storage existence check failed:', error instanceof Error ? error.message : error);
        return null;
      }
    })
  );
  return missing.filter((u): u is string => u !== null);
}

/**
 * The URLs that are neither this workspace's library nor a stored file of its
 * own, and not in `allowed`. Port of `_media_outside_workspace`: one library
 * read, then a storage read for each workspace storage URL that is not a
 * library record, so a link to a file that is gone is refused here instead of
 * failing at publish.
 */
export async function mediaOutsideWorkspace(
  workspaceId: string,
  urls: string[],
  allowed: ReadonlySet<string>
): Promise<string[]> {
  const candidates = Array.from(new Set(urls)).filter(
    (u) => typeof u === 'string' && u.length > 0 && !allowed.has(u)
  );
  if (!candidates.length) return [];
  const inLibrary = await getMediaTypesByUrl(workspaceId, candidates);
  const left = candidates.filter((u) => !inLibrary.has(u));
  const stored = left.filter((u) => isWorkspaceStorageUrl(u, workspaceId));
  const missing = new Set(await missingStorageObjects(workspaceId, stored));
  return left.filter((u) => !stored.includes(u) || missing.has(u));
}

/**
 * The refusal sentence for `refused` (from `mediaOutsideWorkspace`). A link to
 * one of this workspace's files that is not stored gets its own sentence,
 * naming it: importing it with add_media(url=...) would fail too.
 */
export function notInLibraryMessage(base: string, refused: string[], workspaceId: string): string {
  const gone = refused.filter((u) => isWorkspaceStorageUrl(u, workspaceId));
  if (!gone.length) return base;
  const sentence =
    `No file is stored at ${gone.join(', ')}: it was deleted, or the link is mistyped. ` +
    'Nothing was saved. Use a URL that list_media returns, or upload the file again with add_media.';
  return gone.length === refused.length ? sentence : `${base} ${sentence}`;
}

// ---------------------------------------------------------------------------
// Instagram originality
// ---------------------------------------------------------------------------

/**
 * The account's other scheduled or published posts carrying any of these files.
 *
 * Port of `find_media_reuse_on_account`. Instagram has demoted reposted media
 * since 2026-04-30. Matched on the URL without its query (the token differs
 * between copies of one object), queried by `accountId` alone and filtered in
 * memory, so it needs no composite index. Best-effort: it feeds a warning.
 */
export async function findMediaReuseOnAccount(
  accountId: string,
  excludePostId: string,
  urls: string[]
): Promise<OriginalityWarning['reusedIn']> {
  const targets = new Set(urls.filter(Boolean).map((u) => String(u).split('?')[0]));
  if (!accountId || !targets.size) return [];
  try {
    const snap = await getAdminDb().collection('posts').where('accountId', '==', accountId).get();
    const reused: OriginalityWarning['reusedIn'] = [];
    for (const doc of snap.docs) {
      if (doc.id === excludePostId) continue;
      const data = doc.data() || {};
      if (data.deletedAt || (data.status !== 'scheduled' && data.status !== 'published')) continue;
      const media = (data.content?.mediaUrls as unknown[] | undefined) || [];
      if (media.some((u) => targets.has(String(u).split('?')[0]))) {
        reused.push({
          id: doc.id,
          status: (data.status as string) || '',
          scheduledFor: pythonIsoformat(data.scheduledFor),
        });
      }
    }
    return reused;
  } catch (error) {
    // error-reporting: log-only — a lookup behind an advisory warning. A
    // failure means no warning, which is what the post had before.
    console.warn('[attach-media] media reuse lookup failed:', error);
    return [];
  }
}

// ---------------------------------------------------------------------------
// The write
// ---------------------------------------------------------------------------

/**
 * Attach `urls` to each post in `postIds`.
 *
 * `append` adds them to every post (each target fails alone: a post in another
 * workspace, deleted or already published is listed in `notAttached` while the
 * rest get the files). `replace` takes exactly one post and sets its list; a
 * file Antwork does not hold refuses the request (`media_not_in_library`),
 * except URLs already on the post, so reordering an older post never fails on
 * its own media.
 */
export async function attachMedia(input: AttachMediaInput): Promise<AttachMediaOutcome> {
  const { postIds, urls, mode, actorId, workspaceId } = input;
  const db = getAdminDb();
  const result: AttachMediaResult = { attached: [], notAttached: [], publishBlockers: {} };
  // The library's recorded type for URLs whose extension says nothing, read
  // once per call however many posts share the files.
  const knownTypes = new Map<string, string>();
  const looked = new Set<string>();
  // Attached posts that carried a held send (`awaiting-media.ts`).
  const held: string[] = [];

  for (const postId of postIds) {
    if (!isDocumentId(postId)) {
      result.notAttached.push(notFound(postId));
      continue;
    }
    const ref = db.collection('posts').doc(postId);
    const snap = await ref.get();
    const data = snap.exists ? snap.data() : undefined;
    if (!data || data.deletedAt || data.workspaceId !== workspaceId) {
      // Not a post: an idea's id takes the files too (`setIdeaMedia`).
      // Loaded here, not imported: ideas.ts reaches this module through create-posts.
      const idea =
        input.ideas && !snap.exists
          ? await (await import('@/lib/ideas/ideas')).setIdeaMedia(actorId, workspaceId, postId, urls, mode)
          : null;
      if (!idea) result.notAttached.push(notFound(postId));
      else if (!idea.ok) result.notAttached.push({ postId, reason: 'idea_refused', message: idea.message, refusal: { error: idea.code, message: idea.message } });
      else {
        result.attached.push(postId);
        (result.ideas ??= []).push(postId);
      }
      continue;
    }
    if (data.status === 'published') {
      result.notAttached.push(alreadyPublished(postId));
      continue;
    }

    const current = storedMediaUrls(data);
    const resulting = mode === 'append' ? [...current, ...urls.filter((u) => !current.includes(u))] : urls;
    if (mode === 'replace') {
      // An outside URL saved here only fails at publish: on 2026-10-16 five
      // CloudFront JPEGs went onto an Instagram post and every attempt failed
      // with "Expected Firebase Storage URL". add_media(url=...) imports one.
      const foreign = await mediaOutsideWorkspace(workspaceId, urls, new Set(current));
      if (foreign.length) {
        return {
          ok: false,
          refusal: {
            error: 'media_not_in_library',
            message: notInLibraryMessage(NOT_IN_LIBRARY_MESSAGE, foreign, workspaceId),
            notInLibrary: foreign,
          },
        };
      }
    }

    // A post already committed passed the dispatch guards with its old list;
    // the new one must pass them too, or it fails at its time with nothing
    // said now. On 2026-11-05 a 500 x 249 image appended to a scheduled
    // Instagram carousel was refused by Instagram at 23:00 ("aspect ratio is
    // not supported"). Nothing is written, so the post keeps its old media.
    if (COMMITTED_STATUSES.has(String(data.status))) {
      const refusal = await dispatchRefusal(
        postId,
        { ...data, content: { ...(isRecord(data.content) ? data.content : {}), mediaUrls: resulting } },
        workspaceId
      );
      if (refusal) {
        result.notAttached.push(publishBlocked(postId, refusal, resulting.length));
        continue;
      }
    }

    try {
      const fields: Json = { updatedAt: FieldValue.serverTimestamp(), updatedBy: actorId };
      // `arrayUnion()` with nothing in it throws here, where Python's
      // `ArrayUnion([])` was a no-op on the list.
      if (mode === 'replace') fields['content.mediaUrls'] = urls;
      else if (urls.length) fields['content.mediaUrls'] = FieldValue.arrayUnion(...urls);
      await ref.update(fields);
    } catch (error) {
      await reportServerError(error, 'posts.attach_media', {
        distinctId: actorId,
        workspaceId,
        mode,
      });
      result.notAttached.push(attachFailed(postId));
      continue;
    }
    result.attached.push(postId);
    if (data.awaitingMedia && resulting.length) held.push(postId);

    // Classified as the draft and dispatch checks classify: the extension,
    // else the library's recorded type.
    const unknown = resulting.filter((u) => detectMediaTypeFromUrl(u) === null && !looked.has(u));
    if (unknown.length) {
      for (const u of unknown) looked.add(u);
      for (const [u, type] of await getMediaTypesByUrl(workspaceId, unknown)) knownTypes.set(u, type);
    }
    // Recorded video lengths, where the platform has a cap or a floor: an
    // Instagram video under 3 seconds is said here, not at its time.
    const platform = (data.platform as string) || '';
    const target = {
      platform,
      accountId: (data.accountId as string | undefined) ?? null,
      platformMetadata: data.platformMetadata,
    };
    const reel = platform === 'facebook' && publishTypeFor(data.platformMetadata, target.accountId) === 'reel';
    const videos = resulting.filter((u) => classifyMedia(u, knownTypes) === 'video');
    const durations =
      videos.length && (reel || maxDurationSecondsFor(platform) || minDurationSecondsFor(platform))
        ? await videoDurations(workspaceId, videos)
        : null;
    // The kind of media first (a Facebook Reel's one video, 3 to 90 seconds,
    // and a story's 60 seconds, before the platform's own rule), then the
    // files themselves (a size, an Instagram feed image's aspect ratio), read
    // only where a rule applies. Instagram and Facebook have caps of their
    // own, so a story's videos are always measured.
    const blocker =
      facebookReelProblem(target, resulting, knownTypes, durations) ??
      storyVideoProblem(target, resulting, knownTypes, durations) ??
      checkMediaForPublish(platform, resulting, knownTypes, durations) ??
      (await mediaFileBlocker(target, resulting, knownTypes));
    if (blocker) result.publishBlockers[postId] = blocker;

    // Non-blocking: reuse is sometimes deliberate, so the model hears it and
    // tells the user rather than being refused.
    if (mode === 'replace' && data.platform === 'instagram' && data.accountId && urls.length) {
      const reused = await findMediaReuseOnAccount(data.accountId as string, postId, urls);
      if (reused.length) {
        result.originalityWarning = { message: ORIGINALITY_MESSAGE, reusedIn: reused.slice(0, 5) };
      }
    }
  }

  // The image a held ChatGPT send was waiting for: send it now, with every
  // check a send runs. Loaded here, not imported: the send reaches back
  // into this module's neighbours.
  if (held.length) {
    const { releaseAwaitingMedia } = await import('./awaiting-media');
    for (const postId of held) {
      const outcome = await releaseAwaitingMedia({ postId, workspaceId });
      if (outcome) (result.awaitingSend ??= []).push(outcome);
    }
  }

  return { ok: true, ...result };
}
