import { getAdminDb } from '@/lib/firebase-admin';
import { isDocumentId } from '@/lib/firestore-ids';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { liveReadNow, wantsLiveRead } from '@/lib/services/metrics-refresh-service';
import { postDetail } from './post-result';

/**
 * One post as `GET /api/v1/posts/{id}` answers it, or null when the caller has
 * no such post. The one read behind the one-post endpoint and
 * `GET /api/v1/posts?ids=` (#3096), so a post reads the same either way.
 *
 * Soft-deleted posts are gone as far as the API is concerned, and a post owned
 * by somebody else reads as missing: a 403 would confirm the id exists.
 */
export async function readPostDetail(
  ownerId: string,
  postId: string,
): Promise<Awaited<ReturnType<typeof postDetail>> | 'youtube' | null> {
  const ref = isDocumentId(postId) ? getAdminDb().collection('posts').doc(postId) : null;
  const snap = ref ? await ref.get() : null;
  let data = snap?.exists ? (snap.data() as Record<string, unknown>) : undefined;
  if (!data || data.deletedAt || !(await isWorkspaceMember(ownerId, String(data.workspaceId ?? '')))) return null;
  // YouTube is not on the API, its posts' data included (`youtube_not_available_via_api`).
  if (data.platform === 'youtube') return 'youtube';

  // A published post whose numbers are older than its network's floor is
  // read from its network now, as MCP `get_post` does (`liveReadNow`), rather than answered empty.
  if (ref && wantsLiveRead(data, Date.now()) && (await liveReadNow(ref))) {
    data = ((await ref.get()).data() as Record<string, unknown> | undefined) ?? data;
  }

  // What it still needs before it can publish, and the composer links: the
  // same `readiness` a created `post_result` carries, from the same helpers.
  return postDetail(postId, data);
}

/** Reads in flight at once for a batch, as MCP's `_BATCH_READ_CONCURRENCY`. */
const BATCH_READ_CONCURRENCY = 8;

/**
 * Several posts, each as `readPostDetail` answers it: the ones found, in the
 * order asked, and the ids that are not the caller's posts.
 */
export async function readPostDetails(
  ownerId: string,
  postIds: string[],
): Promise<{ posts: Array<Awaited<ReturnType<typeof postDetail>>>; notFound: string[] }> {
  const read: Array<Awaited<ReturnType<typeof postDetail>> | null> = new Array(postIds.length).fill(null);
  let next = 0;
  const worker = async () => {
    while (next < postIds.length) {
      const i = next++;
      const detail = await readPostDetail(ownerId, postIds[i]);
      // A YouTube post is not on the API: listed with the ids not found.
      read[i] = detail === 'youtube' ? null : detail;
    }
  };
  await Promise.all(Array.from({ length: Math.min(BATCH_READ_CONCURRENCY, postIds.length) }, worker));
  return {
    posts: read.filter((post): post is Awaited<ReturnType<typeof postDetail>> => post !== null),
    notFound: postIds.filter((_, i) => read[i] === null),
  };
}
