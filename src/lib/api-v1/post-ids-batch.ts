import type { ApiErrorType } from './errors';
import { apiErrorDocUrl } from '@/lib/troubleshooting-links';

/**
 * The parts every `/api/v1` batch over stored posts shares (#3096): reading
 * `postIds`, the `too_many_posts` refusal, and the per-post answer of the
 * batches that change or remove posts.
 *
 * A post is answered alone: one that is missing or refused never stops the
 * others, as on MCP's `post_ids` batches. The request is one request against
 * the rate limit however many posts it names.
 */

type Json = Record<string, unknown>;

export interface BatchRefusal {
  ok: false;
  code: string;
  message: string;
  param: string;
}

/**
 * The `too_many_posts` message with the split to send instead, as MCP's
 * `_too_many_posts`: "40 sent in `postIds`; one call takes at most 25. Send 2
 * calls instead, postIds 1-25, then 26-40."
 */
export function tooManyPosts(sent: number, max: number, field: string): BatchRefusal {
  const calls = Math.ceil(sent / max);
  const ranges = Array.from({ length: calls }, (_, i) => {
    const first = i * max + 1;
    const last = Math.min(sent, (i + 1) * max);
    return first === last ? `${first}` : `${first}-${last}`;
  });
  return {
    ok: false,
    code: 'too_many_posts',
    message: `${sent} sent in \`${field}\`; one call takes at most ${max}. Send ${calls} calls instead, ${field} ${ranges.join(', then ')}.`,
    param: field,
  };
}

/**
 * Post ids from a body field or the `ids` query parameter: one to *max*
 * non-empty strings. A repeated id counts once, in the place it first appears:
 * a post is acted on once per call.
 */
export function readPostIds(value: unknown, max: number, field: string): { ok: true; ids: string[] } | BatchRefusal {
  const raw = typeof value === 'string' ? value.split(',') : value;
  if (!Array.isArray(raw) || !raw.length || !raw.every((id) => typeof id === 'string')) {
    return { ok: false, code: 'invalid_body', message: `\`${field}\` is a list of post ids, at least one.`, param: field };
  }
  const ids = [...new Set((raw as string[]).map((id) => id.trim()).filter(Boolean))];
  if (!ids.length) {
    return { ok: false, code: 'invalid_body', message: `\`${field}\` is a list of post ids, at least one.`, param: field };
  }
  if (ids.length > max) return tooManyPosts(ids.length, max, field);
  return { ok: true, ids };
}

/** One post a batch could not act on: the error envelope's `error`, on its row. */
export interface PostErrorRow {
  object: 'post_error';
  id: string | null;
  error: { type: ApiErrorType; code: string; message: string; param?: string; doc_url?: string };
}

/** The HTTP status the row's error would have had as the answer of a one-post call. */
const rowStatus = new WeakMap<PostErrorRow, number>();

export function postErrorRow(
  id: string | null,
  status: number,
  type: ApiErrorType,
  code: string,
  message: string,
  param?: string,
): PostErrorRow {
  const row: PostErrorRow = { object: 'post_error', id, error: { type, code, message, ...(param ? { param } : {}), ...apiErrorDocUrl(code) } };
  rowStatus.set(row, status);
  return row;
}

/**
 * A one-post answer that refused, as that post's row: the answer's `error`,
 * and whatever rode beside it (the `post` as it now stands when an edit was
 * saved and only its new time refused).
 */
export function postErrorFromAnswer(id: string, status: number, body: Json): PostErrorRow {
  const { error, ...rest } = body;
  const row = { object: 'post_error' as const, id, error: error as PostErrorRow['error'], ...rest };
  rowStatus.set(row, status);
  return row;
}

export const postNotFoundRow = (id: string): PostErrorRow =>
  postErrorRow(id, 404, 'invalid_request_error', 'post_not_found', `No post \`${id}\` on this account.`);

export const isPostError = (row: unknown): row is PostErrorRow =>
  !!row && typeof row === 'object' && (row as Json).object === 'post_error';

/**
 * The answer of a batch that changes or removes posts: every row in the order
 * asked, with the counts. 200 when any post went through. When none did, the
 * first row's error is the request's error, with its status, and the rows
 * still ride along (the shape `POST /posts` uses when no target is accepted).
 */
export function changeBatchAnswer(
  object: string,
  rows: Array<Json | PostErrorRow>,
  doneKey: string,
): { status: number; body: Json } {
  const failed = rows.filter(isPostError);
  const body: Json = { object, [doneKey]: rows.length - failed.length, failedCount: failed.length, posts: rows };
  if (failed.length < rows.length || !failed.length) return { status: 200, body };
  return { status: rowStatus.get(failed[0]) ?? 400, body: { error: failed[0].error, ...body } };
}
