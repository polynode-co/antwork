import { FieldPath, Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { decodeListCursor, encodeListCursor } from '@/lib/posts/list-posts';

/**
 * The workspace media library: the `media` collection, one doc per file.
 *
 * Every reader and writer of the library goes through here: the web media
 * route (`/api/workspace/[workspaceId]/media`), the public API
 * (`/api/v1/media`), and, once it moves, the MCP server's `list_media` /
 * `delete_media`. Authorization is the caller's job (a member of the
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
  return snapshot.docs.map((doc) => ({
    id: doc.id,
    ...doc.data(),
    uploadedAt: doc.data()?.uploadedAt?.toDate?.()?.toISOString() || new Date().toISOString(),
  }));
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

export interface RegisterMediaInput {
  workspaceId: string;
  userId: string;
  url: string;
  name: string;
  type: string;
  size?: number;
  tags?: string[];
  durationSeconds?: unknown;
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
  const ref = await getAdminDb().collection(MEDIA_COLLECTION).add(mediaDoc);
  return ref.id;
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
 * Best-effort: a failed lookup returns [] and the delete proceeds, as in
 * Python. The storage blob survives a deleted library doc either way.
 */
export async function findPostsUsingMedia(workspaceId: string, mediaUrl: string): Promise<PostUsingMedia[]> {
  if (!workspaceId || !mediaUrl) return [];
  const target = mediaUrl.split('?')[0];
  try {
    const snap = await getAdminDb().collection('posts').where('workspaceId', '==', workspaceId).get();
    const using: PostUsingMedia[] = [];
    for (const doc of snap.docs) {
      const data = doc.data() as Record<string, unknown>;
      const content = (data.content as { mediaUrls?: unknown } | undefined) ?? {};
      const urls = Array.isArray(content.mediaUrls) ? content.mediaUrls : [];
      if (urls.some((u) => String(u).split('?')[0] === target)) {
        const at = data.scheduledFor as { toDate?: () => Date } | undefined;
        using.push({
          id: doc.id,
          status: String(data.status ?? ''),
          scheduledFor: at?.toDate ? at.toDate().toISOString() : null,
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
 *   posts are returned. MCP and the API refuse; the web media page only offers
 *   unused files for deletion and does not ask.
 */
export async function deleteMedia(
  workspaceId: string,
  mediaId: string,
  options: { refuseInUse: boolean },
): Promise<DeleteMediaResult> {
  const ref = getAdminDb().collection(MEDIA_COLLECTION).doc(mediaId);
  const snap = await ref.get();
  if (!snap.exists) return { status: 'not_found' };
  const data = (snap.data() ?? {}) as Record<string, unknown>;
  if (data.workspaceId !== workspaceId) return { status: 'other_workspace' };

  if (options.refuseInUse) {
    const usedInPosts = await findPostsUsingMedia(workspaceId, String(data.url ?? ''));
    if (usedInPosts.length) return { status: 'in_use', name: String(data.name || 'That file'), usedInPosts };
  }

  await ref.delete();
  return { status: 'deleted', mediaId };
}

/** Read one library doc, or null. */
export async function getMedia(mediaId: string): Promise<Record<string, unknown> | null> {
  const snap = await getAdminDb().collection(MEDIA_COLLECTION).doc(mediaId).get();
  return snap.exists ? ((snap.data() ?? {}) as Record<string, unknown>) : null;
}

// ---------------------------------------------------------------------------
// A file stored by the server (a URL ingest, plan A6): its library type and
// name, as the agent's `register_media_record` derives them.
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
