import { FieldPath, FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { isDocumentId } from '@/lib/firestore-ids';
import { decodeListCursor, encodeListCursor } from '@/lib/posts/list-posts';
import { pyGet, pythonIsoformat } from '@/lib/mcp/python-format';
import { countMediaUsage, mediaUsageKey } from '@/lib/media/usage-key';
import { readVideoDetails, videoDetailFields, type MediaSavedVia, type VideoDetails } from '@/lib/media/video-details';

/**
 * The workspace media library: the `media` collection, one doc per file.
 *
 * Every reader and writer of the library goes through here: the web media
 * route (`/api/workspace/[workspaceId]/media`), the public API
 * (`/api/v1/media`), and the MCP server's `list_media` / `delete_media`
 * (the internal `list-media` / `delete-media` routes). Authorization is the caller's job (a member of the
 * workspace on the web, the key's owner on the API); these functions take a
 * workspace id that has already been checked.
 */

export const MEDIA_COLLECTION = 'media';

export const MEDIA_TYPES = ['image', 'video', 'document'] as const;
export type MediaKind = (typeof MEDIA_TYPES)[number];

/** `pdf` is what people call a document; it is stored as `document`. */
export function normalizeMediaType(value: string): MediaKind | null {
  const lowered = value.toLowerCase();
  if (lowered === 'pdf') return 'document';
  return (MEDIA_TYPES as readonly string[]).includes(lowered) ? (lowered as MediaKind) : null;
}

function libraryQuery(workspaceId: string) {
  return getAdminDb()
    .collection(MEDIA_COLLECTION)
    .where('workspaceId', '==', workspaceId)
    .orderBy('uploadedAt', 'desc');
}

/** How many files the library holds, from an aggregation rather than reading them. */
export async function countMedia(workspaceId: string): Promise<number> {
  const agg = await libraryQuery(workspaceId).count().get();
  return agg.data().count;
}

/**
 * Every file, newest first, as the web media page reads it: the doc spread,
 * `uploadedAt` as ISO. The web page shows the whole library at once.
 */
export async function listAllMedia(workspaceId: string): Promise<Array<Record<string, unknown>>> {
  const snapshot = await libraryQuery(workspaceId).get();
  return snapshot.docs.map((doc) => {
    const { savedVia: _savedVia, ...data } = doc.data();
    return {
      id: doc.id,
      ...data,
      ...readVideoDetails(data),
      uploadedAt: data.uploadedAt?.toDate?.()?.toISOString() || new Date().toISOString(),
    };
  });
}

export interface MediaPage {
  items: Array<{ id: string; data: Record<string, unknown> }>;
  nextCursor: string | null;
}

/**
 * One page of the library, newest first, optionally one type.
 *
 * Index-backed: (workspaceId, uploadedAt desc) and (workspaceId, type,
 * uploadedAt desc). A file without `uploadedAt` is not in an ordered query;
 * the web upload and every MCP path write it, so only pre-2025 leftovers lack
 * it, and the Python `list_media` backfills those when it meets them.
 */
export async function listMediaPage(input: {
  workspaceId: string;
  type?: MediaKind;
  limit: number;
  cursor?: string | null;
}): Promise<MediaPage | { error: 'invalid_cursor' }> {
  let query = getAdminDb()
    .collection(MEDIA_COLLECTION)
    .where('workspaceId', '==', input.workspaceId) as FirebaseFirestore.Query;
  if (input.type) query = query.where('type', '==', input.type);
  query = query.orderBy('uploadedAt', 'desc').orderBy(FieldPath.documentId(), 'desc');

  if (input.cursor) {
    const cursor = decodeListCursor(input.cursor);
    if (!cursor) return { error: 'invalid_cursor' };
    query = query.startAfter(Timestamp.fromMillis(cursor.millis), cursor.id);
  }

  const snap = await query.limit(input.limit + 1).get();
  const rows = snap.docs.slice(0, input.limit);
  const last = rows[rows.length - 1];
  const millis = (v: unknown) => (v as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
  return {
    items: rows.map((d) => ({ id: d.id, data: d.data() as Record<string, unknown> })),
    nextCursor: snap.docs.length > input.limit && last ? encodeListCursor(millis(last.get('uploadedAt')), last.id) : null,
  };
}

/** One library item as MCP `list_media` returns it, before the agent signs `url`. */
export interface AgentMediaItem {
  id: string;
  url: unknown;
  name: unknown;
  type: unknown;
  size: unknown;
  uploadedAt: string | null;
  /** A video's own, when it has them. */
  title?: string;
  description?: string;
  suggestedAt?: string;
}

/**
 * Workspaces whose library this process has seen with no file missing
 * `uploadedAt`, so `listMediaForAgent` stops scanning for them. Per instance,
 * like the agent's `_media_uploaded_at_clean`.
 */
const uploadedAtClean = new Set<string>();

/** Tests only: forget which workspaces were found clean. */
export function resetMediaLibraryScanCache(): void {
  uploadedAtClean.clear();
}

/**
 * One page of the library as MCP `list_media` reads it. Port of the agent's
 * `get_workspace_media` (`agent-service/app/firestore/posts.py`), kept to its
 * exact output:
 *
 * - newest first, optionally one `type` (compared as given; the agent maps
 *   `pdf` to `document` before it asks);
 * - the cursor is a doc id. The page resumes after that doc; an id that is
 *   gone or in another workspace is ignored and the first page comes back;
 * - `nextCursor` is the last item's id when the page is full;
 * - on the first page, files with no `uploadedAt` (which an ordered query
 *   cannot see) are appended after the ordered ones, and given an
 *   `uploadedAt` (their `createdAt`, else now) so the next listing orders
 *   them. A workspace found to have none is not scanned again by this
 *   process.
 *
 * `url` is the stored URL: the agent turns it into a fetchable link
 * (`ensure_firebase_token`) itself, as that signs with its own identity.
 */
export async function listMediaForAgent(input: {
  workspaceId: string;
  type?: string | null;
  limit: number;
  cursorId?: string | null;
}): Promise<{ items: AgentMediaItem[]; nextCursor: string | null }> {
  const db = getAdminDb();
  let base = db.collection(MEDIA_COLLECTION).where('workspaceId', '==', input.workspaceId) as FirebaseFirestore.Query;
  if (input.type) base = base.where('type', '==', input.type);
  let ordered = base.orderBy('uploadedAt', 'desc');

  if (input.cursorId) {
    try {
      const cursor = await db.collection(MEDIA_COLLECTION).doc(input.cursorId).get();
      if (cursor.exists && (cursor.data() ?? {}).workspaceId === input.workspaceId) {
        ordered = ordered.startAfter(cursor);
      }
    } catch {
      // error-reporting: log-only — a bad cursor falls through to the first
      // page rather than breaking pagination, as in the agent.
    }
  }

  const orderedDocs = (await ordered.limit(input.limit).get()).docs;
  const nextCursor = orderedDocs.length === input.limit ? orderedDocs[orderedDocs.length - 1].id : null;
  const docs: FirebaseFirestore.QueryDocumentSnapshot[] = [...orderedDocs];

  if (!input.cursorId && !uploadedAtClean.has(input.workspaceId)) {
    const seen = new Set(orderedDocs.map((d) => d.id));
    const extras = (await base.limit(500).get()).docs.filter((d) => !seen.has(d.id) && !(d.data() ?? {}).uploadedAt);
    if (!extras.length) {
      uploadedAtClean.add(input.workspaceId);
    } else {
      await Promise.all(
        extras.map(async (d) => {
          try {
            await d.ref.update({ uploadedAt: (d.data() ?? {}).createdAt || FieldValue.serverTimestamp() });
          } catch (error) {
            // error-reporting: log-only — the backfill is opportunistic and
            // retries on the next listing.
            console.warn(`[media-library] uploadedAt backfill failed on ${d.id}:`, error instanceof Error ? error.message : error);
          }
        }),
      );
      docs.push(...extras);
    }
  }

  return {
    items: docs.map((d) => {
      const data = (d.data() ?? {}) as Record<string, unknown>;
      return {
        id: d.id,
        url: pyGet(data, 'url', ''),
        name: pyGet(data, 'name', ''),
        type: pyGet(data, 'type', ''),
        size: pyGet(data, 'size', 0),
        uploadedAt: pythonIsoformat(data.uploadedAt),
        ...(Object.fromEntries(Object.entries(readVideoDetails(data)).filter(([, value]) => value)) as Partial<Record<keyof VideoDetails, string>>),
      };
    }),
    nextCursor,
  };
}

export interface RegisterMediaInput {
  workspaceId: string;
  userId: string;
  url: string;
  name: string;
  type: string;
  size?: number;
  tags?: string[];
  durationSeconds?: unknown;
  /** `add_media(url=…)` / `POST /api/v1/media` only: what `findRecentIngest` matches on. */
  source?: { urlHash: string; mimeType: string };
  /** Which door the file came in through. Never returned by any surface. */
  savedVia?: MediaSavedVia;
  /** Videos only: what the person or their agent said about it. */
  details?: Partial<VideoDetails>;
}

/**
 * Record a file that is already in storage. Returns the new media id.
 *
 * `durationSeconds` is only written when it was actually measured (videos,
 * decodable container). It is deliberately absent rather than 0 otherwise:
 * the platform duration checks refuse only on a number they read, and a zero
 * would read as "no length" everywhere downstream, not as "unknown".
 */
export async function registerMedia(input: RegisterMediaInput): Promise<string> {
  const mediaDoc: Record<string, unknown> = {
    workspaceId: input.workspaceId,
    url: input.url,
    name: input.name,
    type: input.type,
    size: input.size || 0,
    uploadedAt: new Date(),
    uploadedBy: input.userId,
    usedInPosts: 0,
    tags: input.tags || [],
  };
  const duration = input.durationSeconds;
  if (typeof duration === 'number' && Number.isFinite(duration) && duration > 0) {
    mediaDoc.durationSeconds = duration;
  }
  if (input.source) {
    mediaDoc.sourceUrlHash = input.source.urlHash;
    mediaDoc.mimeType = input.source.mimeType;
  }
  if (input.savedVia) mediaDoc.savedVia = input.savedVia;
  if (input.details && input.type === 'video') Object.assign(mediaDoc, videoDetailFields(input.details));
  const ref = await getAdminDb().collection(MEDIA_COLLECTION).add(mediaDoc);
  return ref.id;
}

export type UpdateVideoDetailsResult = 'updated' | 'not_found' | 'not_a_video';

/** Set a library video's title, description or suggested time. The caller has checked the workspace. */
export async function updateVideoDetails(
  workspaceId: string,
  mediaId: string,
  details: Partial<VideoDetails>,
): Promise<UpdateVideoDetailsResult> {
  const ref = getAdminDb().collection(MEDIA_COLLECTION).doc(mediaId);
  const data = (await ref.get()).data();
  if (!data || data.workspaceId !== workspaceId) return 'not_found';
  if (data.type !== 'video') return 'not_a_video';
  await ref.update({ ...videoDetailFields(details), detailsUpdatedAt: new Date() });
  return 'updated';
}

export type FillVideoDetailsResult = { ok: true; saved: Partial<VideoDetails>; kept: (keyof VideoDetails)[] } | { ok: false; code: 'media_not_found' | 'not_a_video' };

/** Set only the details a library video does not have yet, so nobody's text is replaced. The caller has checked the workspace. */
export async function fillVideoDetails(workspaceId: string, mediaId: string, details: Partial<VideoDetails>): Promise<FillVideoDetailsResult> {
  const db = getAdminDb();
  const ref = db.collection(MEDIA_COLLECTION).doc(mediaId);
  return db.runTransaction<FillVideoDetailsResult>(async (tx) => {
    const data = (await tx.get(ref)).data();
    if (!data || data.workspaceId !== workspaceId) return { ok: false, code: 'media_not_found' };
    if (data.type !== 'video') return { ok: false, code: 'not_a_video' };
    const current = readVideoDetails(data);
    const given = (Object.keys(details) as (keyof VideoDetails)[]).filter((key) => details[key]);
    const saved = Object.fromEntries(given.filter((key) => !current[key]).map((key) => [key, details[key]])) as Partial<VideoDetails>;
    if (Object.keys(saved).length) tx.update(ref, { ...videoDetailFields(saved), detailsUpdatedAt: new Date() });
    // The same text again is not a conflict.
    return { ok: true, saved, kept: given.filter((key) => current[key] && current[key] !== details[key]) };
  });
}

export interface PostUsingMedia {
  id: string;
  status: string;
  scheduledFor: string | null;
}

/**
 * Posts in this workspace that have this file attached. Port of Python
 * `find_posts_using_media` (`agent-service/app/firestore/posts.py`).
 *
 * MATCHED ON THE STORAGE PATH, NOT THE URL: the library stores
 * `...file.mp4?alt=media` while a post keeps the same file with a `&token=`,
 * so a URL comparison finds nothing, every time. Queried by `workspaceId`
 * alone and filtered in memory, so it needs no composite index.
 *
 * A deleted post does not hold a file: deleting a published post only sets
 * `deletedAt` (`deletePostWithCascade`), and that post can no longer be seen
 * or edited, so counting it left the file impossible to delete. The library
 * delete removes only the library doc; the storage blob stays either way.
 *
 * Best-effort: a failed lookup returns [] and the delete proceeds, as in
 * Python. The storage blob survives a deleted library doc either way.
 */
export async function findPostsUsingMedia(
  workspaceId: string,
  mediaUrl: string,
  options: { formatDate?: (value: unknown) => string | null } = {},
): Promise<PostUsingMedia[]> {
  const formatDate =
    options.formatDate ??
    ((value: unknown) => {
      const at = value as { toDate?: () => Date } | undefined;
      return at?.toDate ? at.toDate().toISOString() : null;
    });
  if (!workspaceId || !mediaUrl) return [];
  const target = mediaUsageKey(mediaUrl);
  try {
    const snap = await getAdminDb().collection('posts').where('workspaceId', '==', workspaceId).get();
    const using: PostUsingMedia[] = [];
    for (const doc of snap.docs) {
      const data = doc.data() as Record<string, unknown>;
      if (data.deletedAt) continue;
      const content = (data.content as { mediaUrls?: unknown } | undefined) ?? {};
      const urls = Array.isArray(content.mediaUrls) ? content.mediaUrls : [];
      if (urls.some((u) => mediaUsageKey(u) === target)) {
        using.push({
          id: doc.id,
          status: String(data.status ?? ''),
          scheduledFor: formatDate(data.scheduledFor),
        });
      }
    }
    return using;
  } catch (error) {
    // error-reporting: log-only — a pre-delete safety lookup. A failure
    // degrades to deleting, as the Python original does; refusing every
    // deletion because Firestore hiccuped would be worse.
    console.warn('[media-library] findPostsUsingMedia failed:', error instanceof Error ? error.message : error);
    return [];
  }
}

/**
 * Each library item with `usedInPosts` counted now from the workspace's posts,
 * matched as the delete check matches (`mediaUsageKey`).
 *
 * The stored `usedInPosts` is written as 0 at upload and never updated, and
 * the browser's own count comes from a post list read when the page opened: a
 * file attached since (an AI tool attaching it through MCP) read as unused,
 * and Delete was then refused. One read of the workspace's posts, the same
 * query the delete check runs.
 *
 * Best-effort: when the posts cannot be read the stored values stand, and the
 * delete check still refuses a file in use.
 */
export async function withCurrentUsage(
  workspaceId: string,
  media: Array<Record<string, unknown>>,
): Promise<Array<Record<string, unknown>>> {
  if (!media.length) return media;
  let usage: Map<string, number>;
  try {
    const snap = await getAdminDb().collection('posts').where('workspaceId', '==', workspaceId).get();
    // Deleted posts skipped, as the delete check skips them.
    usage = countMediaUsage(
      snap.docs
        .map((doc) => doc.data() as { content?: { mediaUrls?: unknown }; deletedAt?: unknown })
        .filter((post) => !post.deletedAt),
    );
  } catch (error) {
    // error-reporting: log-only — the list still loads with the stored counts,
    // and the server refuses deleting a file in use regardless.
    console.warn('[media-library] usage count failed:', error instanceof Error ? error.message : error);
    return media;
  }
  return media.map((item) => ({ ...item, usedInPosts: usage.get(mediaUsageKey(item.url)) ?? 0 }));
}

export type DeleteMediaResult =
  | { status: 'deleted'; mediaId: string }
  | { status: 'not_found' }
  | { status: 'other_workspace' }
  | { status: 'in_use'; name: string; usedInPosts: PostUsingMedia[] };

/**
 * Delete one library doc (the file in storage stays). Port of the MCP
 * `delete_media` tool around Python `delete_media_item`:
 *
 * - a doc that does not exist, or belongs to another workspace, is not deleted;
 *   the caller decides what to call that (the web says 404 / 403, the API says
 *   404 to both);
 * - with `refuseInUse`, a file still attached to a post is not deleted, and the
 *   posts are returned. MCP, the API and the web media page all refuse; the
 *   page's own usage count is computed in the browser and can be stale.
 */
export async function deleteMedia(
  workspaceId: string,
  mediaId: string,
  options: { refuseInUse: boolean; formatDate?: (value: unknown) => string | null },
): Promise<DeleteMediaResult> {
  if (!isDocumentId(mediaId)) return { status: 'not_found' };
  const ref = getAdminDb().collection(MEDIA_COLLECTION).doc(mediaId);
  const snap = await ref.get();
  if (!snap.exists) return { status: 'not_found' };
  const data = (snap.data() ?? {}) as Record<string, unknown>;
  if (data.workspaceId !== workspaceId) return { status: 'other_workspace' };

  if (options.refuseInUse) {
    const usedInPosts = await findPostsUsingMedia(workspaceId, String(data.url ?? ''), {
      formatDate: options.formatDate,
    });
    if (usedInPosts.length) return { status: 'in_use', name: String(data.name || 'That file'), usedInPosts };
  }

  await ref.delete();
  return { status: 'deleted', mediaId };
}

/** Read one library doc, or null. */
export async function getMedia(mediaId: string): Promise<Record<string, unknown> | null> {
  if (!isDocumentId(mediaId)) return null;
  const snap = await getAdminDb().collection(MEDIA_COLLECTION).doc(mediaId).get();
  return snap.exists ? ((snap.data() ?? {}) as Record<string, unknown>) : null;
}

// ---------------------------------------------------------------------------
// A file stored by the server (a URL ingest, plan A6): its library type and
// name, as the agent's `register_media_record` derived them (gone: the
// agent's own files are recorded through the internal media-register route).
// ---------------------------------------------------------------------------

/**
 * `document`, `video` or `image`, from the source URL's extension, then the
 * sniffed MIME type. Port of `_derive_media_type` (`agent-service/app/firestore/posts.py`).
 */
export function mediaKindFromSource(urlHint: string | null | undefined, mimeType: string): MediaKind {
  const lowered = (urlHint || '').toLowerCase().split('?')[0];
  if (lowered.endsWith('.pdf') || mimeType === 'application/pdf') return 'document';
  if (mimeType.startsWith('video/') || ['.mp4', '.mov', '.webm', '.avi', '.m4v'].some((e) => lowered.endsWith(e))) {
    return 'video';
  }
  return 'image';
}

/** The source URL's file name, else `upload.<subtype>`. Port of `_derive_media_name`. */
export function mediaNameFromSource(urlHint: string | null | undefined, mimeType: string): string {
  if (urlHint) {
    const base = urlHint.split('/').pop()?.split('?')[0];
    if (base) return base;
  }
  return `upload.${mimeType.includes('/') ? mimeType.split('/').pop() : 'bin'}`;
}

// ---------------------------------------------------------------------------
// Media named by id or by URL (plan A6): a post's `media` on the API.
// ---------------------------------------------------------------------------

/** A reference that is a URL; anything else names a library item by id. */
export const isMediaUrl = (ref: string): boolean => /^https?:\/\//i.test(ref);

/**
 * Each reference as the URL a post stores: a URL as given, a library id as
 * its item's `url`, in order. An id that is not an item in this workspace is
 * `missing`, and nothing resolves.
 */
export async function resolveMediaRefs(
  workspaceId: string,
  refs: string[],
): Promise<{ ok: true; urls: string[] } | { ok: false; missing: string[] }> {
  const ids = Array.from(new Set(refs.filter((r) => !isMediaUrl(r))));
  if (!ids.length) return { ok: true, urls: refs };
  const docs = await Promise.all(ids.map((id) => getMedia(id)));
  const urlById = new Map<string, string>();
  const missing: string[] = [];
  ids.forEach((id, i) => {
    const doc = docs[i];
    if (doc && doc.workspaceId === workspaceId && typeof doc.url === 'string' && doc.url) urlById.set(id, doc.url);
    else missing.push(id);
  });
  if (missing.length) return { ok: false, missing };
  return { ok: true, urls: refs.map((r) => (isMediaUrl(r) ? r : urlById.get(r)!)) };
}
