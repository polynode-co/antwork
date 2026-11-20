import { reportServerError } from '@/lib/server-error-reporting';
import { MAX_BATCH_MEDIA } from './batch-limits';
import { mediaListProblem, setOnePostMedia } from './post-media';
import { changeBatchAnswer, postErrorFromAnswer, postErrorRow, tooManyPosts, type BatchRefusal, type PostErrorRow } from './post-ids-batch';

/**
 * `PUT /api/v1/posts/media` `{updates: [{postId, media}]}` (#3181): the media
 * lists of several posts set in one request. MCP `attach_media(updates=…)`:
 * every entry is the one-post set (`setOnePostMedia`,
 * `PUT /api/v1/posts/{id}/media`), answered alone, one after another in the
 * order given.
 */

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value);

/** One post and what its entry carried beside the id: `media`, and anything sent by mistake. */
export interface MediaEntry {
  postId: string;
  fields: Json;
}

const invalid = (message: string, param: string): BatchRefusal => ({ ok: false, code: 'invalid_body', message, param });

/**
 * The entries of a media body: `updates`, one `{postId, media}` per post. Each
 * entry's list is checked on its own row, not here; a post with two entries is
 * refused here, because which list it ends with would depend on their order.
 */
export function readMediaEntries(body: Json): { ok: true; entries: MediaEntry[] } | BatchRefusal {
  const unknown = Object.keys(body).find((key) => key !== 'updates');
  if (unknown) return invalid(`\`${unknown}\` is not a field of this body; it takes \`updates\`, one \`{postId, media}\` entry per post.`, unknown);
  const raw = body.updates;
  if (!Array.isArray(raw) || !raw.length) return invalid('Send `updates`, a list with one `{postId, media}` entry per post.', 'updates');
  if (raw.length > MAX_BATCH_MEDIA) return tooManyPosts(raw.length, MAX_BATCH_MEDIA, 'updates');
  const entries: MediaEntry[] = [];
  const seen = new Set<string>();
  for (const [i, entry] of raw.entries()) {
    const at = `updates[${i}]`;
    if (!isObject(entry)) return invalid('Each entry in `updates` is an object: `{postId, media}`.', at);
    const { postId: rawId, ...fields } = entry;
    const postId = typeof rawId === 'string' ? rawId.trim() : '';
    if (!postId) return invalid('Each entry in `updates` needs a `postId`.', `${at}.postId`);
    if (seen.has(postId)) return invalid(`Post \`${postId}\` has two entries in \`updates\`; put its whole list in one.`, `${at}.postId`);
    seen.add(postId);
    entries.push({ postId, fields });
  }
  return { ok: true, entries };
}

/** Set each entry's media, each on its own; the rows come back in the order given. */
export async function setPostsMedia(entries: MediaEntry[], ownerId: string): Promise<{ status: number; body: Json }> {
  const rows: Array<Json | PostErrorRow> = [];
  for (const { postId, fields } of entries) {
    const unknown = Object.keys(fields).find((key) => key !== 'media');
    if (unknown) {
      rows.push(postErrorRow(postId, 400, 'invalid_request_error', 'invalid_body', `\`${unknown}\` cannot be set here; an entry takes \`postId\` and \`media\`.`, unknown));
      continue;
    }
    const malformed = mediaListProblem(fields.media);
    if (malformed) {
      rows.push(postErrorFromAnswer(postId, malformed.status, malformed.body));
      continue;
    }
    try {
      const answer = await setOnePostMedia({ ownerId, postId, media: fields.media as string[] });
      rows.push(answer.status >= 300 ? postErrorFromAnswer(postId, answer.status, answer.body) : answer.body);
    } catch (error) {
      // One post's failure is ours to look at, and must not stop the rest.
      await reportServerError(error, 'api.v1.posts.media_batch', { distinctId: ownerId });
      rows.push(postErrorRow(postId, 500, 'api_error', 'internal_error', "This post's media could not be set. Retry it."));
    }
  }
  return changeBatchAnswer('post_media_batch', rows, 'updatedCount');
}
