import type { ApiKeyScope } from '@/lib/api-keys/types';
import { planBatch, runBatch, type BatchEntry, type EntryOutcome } from '@/lib/posts/batch-run';
import type { RefusedMove } from '@/lib/posts/batch-layout';
import { reportServerError } from '@/lib/server-error-reporting';
import { commitRefusal } from './commit-refusals';
import { patchBodyProblem, planPatch } from './patch-post';
import { changeBatchAnswer, postErrorFromAnswer, postErrorRow, tooManyPosts, type BatchRefusal, type PostErrorRow } from './post-ids-batch';
import { MAX_BATCH_CHANGE } from './batch-limits';
import { loadOwnPost } from './send';

/**
 * `PATCH /api/v1/posts` `{updates: [{postId, ...}]}` (#3096): several posts
 * each changed its own way. MCP `update_post(updates=…)`: every entry is the
 * one-post edit (`planPatch`, `PATCH /api/v1/posts/{id}`), answered alone, in
 * the order `planBatch` picks and held to the batch's final layout
 * (`runBatch`), so a run of scheduled posts can be retimed in one call.
 */

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value);

/** One post and the fields to change on it (`PATCH_FIELDS`). */
export interface UpdateEntry {
  postId: string;
  fields: Json;
}

const invalid = (message: string, param: string): BatchRefusal => ({ ok: false, code: 'invalid_body', message, param });

/**
 * The entries of an update body: `updates`, one `{postId, ...fields}` per
 * post. What each entry changes is checked on its own row, not here; a post
 * with two entries is refused here, because which one wins would depend on
 * the order the batch runs in.
 */
export function readUpdateEntries(body: Json): { ok: true; entries: UpdateEntry[] } | BatchRefusal {
  const unknown = Object.keys(body).find((key) => key !== 'updates');
  if (unknown) return invalid(`\`${unknown}\` is not a field of this body; it takes \`updates\`, one \`{postId, ...}\` entry per post.`, unknown);
  const raw = body.updates;
  if (!Array.isArray(raw) || !raw.length) return invalid('Send `updates`, a list with one `{postId, ...}` entry per post.', 'updates');
  if (raw.length > MAX_BATCH_CHANGE) return tooManyPosts(raw.length, MAX_BATCH_CHANGE, 'updates');
  const entries: UpdateEntry[] = [];
  const seen = new Set<string>();
  for (const [i, entry] of raw.entries()) {
    const at = `updates[${i}]`;
    if (!isObject(entry)) return invalid('Each entry in `updates` is an object: `{postId, ...}` with the fields to change.', at);
    const { postId: rawId, ...fields } = entry;
    const postId = typeof rawId === 'string' ? rawId.trim() : '';
    if (!postId) return invalid('Each entry in `updates` needs a `postId`.', `${at}.postId`);
    if (seen.has(postId)) return invalid(`Post \`${postId}\` has two entries in \`updates\`; put its changes in one.`, `${at}.postId`);
    seen.add(postId);
    entries.push({ postId, fields });
  }
  return { ok: true, entries };
}

/** A move the batch's final layout refuses, as that post's row. */
function layoutRow(postId: string, { verdict }: RefusedMove): PostErrorRow {
  if ('refusal' in verdict) {
    const refusal = commitRefusal(verdict.refusal)!;
    return postErrorRow(postId, refusal.status, 'invalid_request_error', refusal.code, `${refusal.message} Nothing was changed for this post.`);
  }
  const conflict = { reason: 'batch_conflict' as const, dependsOn: verdict.dependsOn };
  return {
    ...postErrorRow(
      postId,
      409,
      'invalid_request_error',
      conflict.reason,
      `Not moved: at its new time this post would break the account's spacing or daily limit next to post ${conflict.dependsOn.join(', ')}, ` +
        'which stays at its old time because its own entry in this call was refused. Nothing was changed for this post. Fix that post first, then move this one again, or give this one another time.',
    ),
    dependsOn: conflict.dependsOn,
  } as PostErrorRow;
}

/** Make the entries' changes, each on its own; the rows come back in the order given. */
export async function updatePosts(
  entries: UpdateEntry[],
  ownerId: string,
  scopes: readonly ApiKeyScope[],
): Promise<{ status: number; body: Json }> {
  const snaps = await Promise.all(entries.map((entry) => loadOwnPost(entry.postId, ownerId)));
  const planned: BatchEntry[] = entries.map((entry, i) => ({
    postId: entry.postId,
    post: snaps[i]?.data() as Json | undefined,
    ...(typeof entry.fields.scheduledFor === 'string' ? { scheduledFor: entry.fields.scheduledFor } : {}),
    // Back to draft, or to another account: off this account's queue altogether.
    ...(entry.fields.status === 'draft' || typeof entry.fields.accountId === 'string' ? { leavesQueue: true } : {}),
  }));
  const plan = planBatch(planned);

  const runEntry = async (i: number, movingAfter: string[]): Promise<EntryOutcome<Json | PostErrorRow>> => {
    const { postId, fields } = entries[i];
    try {
      const malformed = patchBodyProblem(fields);
      if (malformed) return { row: postErrorFromAnswer(postId, malformed.status, malformed.body), done: false };
      const patch = await planPatch({ ownerId, scopes, postId, body: fields });
      const answer = patch.kind === 'answer' ? patch.answer : await patch.run(movingAfter);
      if (answer.status >= 300) return { row: postErrorFromAnswer(postId, answer.status, answer.body), done: false };
      return { row: answer.body, done: true };
    } catch (error) {
      // One post's failure is ours to look at, and must not stop the rest.
      await reportServerError(error, 'api.v1.posts.update_batch', { distinctId: ownerId });
      return { row: postErrorRow(postId, 500, 'api_error', 'internal_error', 'This post could not be changed. Retry it.'), done: false };
    }
  };

  const rows = await runBatch<Json | PostErrorRow>(
    planned,
    plan,
    runEntry,
    (i, refused) => layoutRow(entries[i].postId, refused),
    (error) => reportServerError(error, 'api.v1.posts.update_batch_layout', { distinctId: ownerId }),
  );
  return changeBatchAnswer('post_update_batch', rows, 'updatedCount');
}
