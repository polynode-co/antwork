import type { DocumentSnapshot } from 'firebase-admin/firestore';
import { isNextSlot, resolveNextSlot } from '@/lib/posts/next-slot';
import { planBatch, runBatch, type BatchEntry, type EntryOutcome } from '@/lib/posts/batch-run';
import type { RefusedMove } from '@/lib/posts/batch-layout';
import { reportServerError } from '@/lib/server-error-reporting';
import { commitRefusal } from './commit-refusals';
import { batchAnswer, type PostResultRow } from './post-batch';
import { postResultLinks } from './post-result';
import { tooManyPosts, type BatchRefusal } from './post-ids-batch';
import { MAX_BATCH_SCHEDULE } from './batch-limits';
import { campaignTikTokSettings, missingPostRow, parseScheduledFor, sendRow } from './send';

/**
 * `POST /api/v1/posts/schedule` (#3096): several stored posts scheduled in one
 * request, each at its own time. MCP `schedule_post(schedules=…)`: every entry
 * is the one-post schedule (`sendStoredPost`), answered alone as a
 * `post_result`, in the order `planBatch` picks and held to the batch's final
 * layout (`runBatch`), so moving a run of scheduled posts does not collide
 * with itself.
 */

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value);

/** One post and the time asked for it. */
export interface ScheduleEntry {
  postId: string;
  /** An ISO time, or `next_slot`. */
  scheduledFor: string;
  /** This entry's own TikTok settings; the call's cover a TikTok entry without them. */
  tiktokSettings?: unknown;
}

const invalid = (message: string, param: string): BatchRefusal => ({ ok: false, code: 'invalid_body', message, param });

/**
 * The entries of a schedule body. Two forms, never both:
 * `{postIds, scheduledFor}` puts every post at one time (or each in its own
 * `next_slot`), and `{schedules: [{postId, scheduledFor}]}` gives each post
 * its own; an entry without a time takes the body's `scheduledFor`.
 */
export function readScheduleEntries(body: Json): { ok: true; entries: ScheduleEntry[]; param: 'postIds' | 'schedules' } | BatchRefusal {
  const shared = typeof body.scheduledFor === 'string' && body.scheduledFor.trim() ? body.scheduledFor.trim() : undefined;
  if (body.postIds !== undefined && body.schedules !== undefined) {
    return invalid('Send `postIds` with one `scheduledFor`, or `schedules` with a time per post, not both.', 'schedules');
  }
  if (body.postIds !== undefined) {
    const raw = body.postIds;
    if (!Array.isArray(raw) || !raw.length || !raw.every((id) => typeof id === 'string' && id.trim())) {
      return invalid('`postIds` is a list of post ids, at least one.', 'postIds');
    }
    if (!shared) return invalid('`scheduledFor` is required with `postIds`: an ISO 8601 date and time, or "next_slot".', 'scheduledFor');
    const ids = [...new Set((raw as string[]).map((id) => id.trim()))];
    if (ids.length > MAX_BATCH_SCHEDULE) return tooManyPosts(ids.length, MAX_BATCH_SCHEDULE, 'postIds');
    return { ok: true, param: 'postIds', entries: ids.map((postId) => ({ postId, scheduledFor: shared })) };
  }
  const raw = body.schedules;
  if (!Array.isArray(raw) || !raw.length) {
    return invalid('Send `schedules`, a list with one `{postId, scheduledFor}` entry per post, or `postIds` with one `scheduledFor`.', 'schedules');
  }
  if (raw.length > MAX_BATCH_SCHEDULE) return tooManyPosts(raw.length, MAX_BATCH_SCHEDULE, 'schedules');
  const entries: ScheduleEntry[] = [];
  const seen = new Set<string>();
  for (const [i, entry] of raw.entries()) {
    const at = `schedules[${i}]`;
    if (!isObject(entry)) return invalid(`Each entry in \`schedules\` is an object: \`{postId, scheduledFor}\`.`, at);
    const unknown = Object.keys(entry).find((key) => !['postId', 'scheduledFor', 'tiktokSettings'].includes(key));
    if (unknown) return invalid(`\`${unknown}\` cannot be set in \`schedules\`; an entry takes postId, scheduledFor and tiktokSettings.`, `${at}.${unknown}`);
    const postId = typeof entry.postId === 'string' ? entry.postId.trim() : '';
    if (!postId) return invalid('Each entry in `schedules` needs a `postId`.', `${at}.postId`);
    // A post goes out once: two entries for one post is a mistake in the request, not a second schedule.
    if (seen.has(postId)) return invalid(`Post \`${postId}\` has two entries in \`schedules\`; a post is scheduled once per call.`, `${at}.postId`);
    seen.add(postId);
    const when = typeof entry.scheduledFor === 'string' && entry.scheduledFor.trim() ? entry.scheduledFor.trim() : shared;
    if (!when) return invalid('Each entry in `schedules` needs its `scheduledFor`, unless the body gives one for all.', `${at}.scheduledFor`);
    if (entry.tiktokSettings !== undefined && entry.tiktokSettings !== null && !isObject(entry.tiktokSettings)) {
      return { ok: false, code: 'invalid_option', message: '`tiktokSettings` must be an object.', param: `${at}.tiktokSettings` };
    }
    entries.push({ postId, scheduledFor: when, ...(isObject(entry.tiktokSettings) ? { tiktokSettings: entry.tiktokSettings } : {}) });
  }
  return { ok: true, param: 'schedules', entries };
}

/** A `post_result` for a post this call did not schedule, before anything was sent. */
function rejected(snap: DocumentSnapshot, reason: string, message: string, extra: Partial<PostResultRow> = {}): PostResultRow {
  const post = snap.data() as Json;
  return {
    object: 'post_result',
    id: snap.id,
    accountId: (post.accountId as string | undefined) ?? null,
    platform: (post.platform as string | undefined) ?? null,
    status: 'rejected',
    reason,
    message,
    readiness: null,
    ...postResultLinks(String(post.workspaceId ?? ''), snap.id),
    ...extra,
  };
}

/** A move the batch's final layout refuses, in the API's words. */
function layoutRow(snap: DocumentSnapshot, { verdict }: RefusedMove): PostResultRow {
  if ('refusal' in verdict) {
    const refusal = commitRefusal(verdict.refusal)!;
    return rejected(snap, refusal.code, refusal.message);
  }
  const conflict = { reason: 'batch_conflict' as const, dependsOn: verdict.dependsOn };
  return rejected(
    snap,
    conflict.reason,
    `Not moved: at its new time this post would break the account's spacing or daily limit next to post ${verdict.dependsOn.join(', ')}, ` +
      'which stays at its old time because its own entry in this call was refused. Fix that post first, then move this one again, or give this one another time.',
    { dependsOn: conflict.dependsOn },
  );
}

/**
 * Schedule the entries, each on its own. *snaps* is in the entries' order,
 * null for an id that is not the caller's post.
 */
export async function schedulePosts(
  entries: ScheduleEntry[],
  snaps: Array<DocumentSnapshot | null>,
  defaultTikTok: unknown,
  ownerId: string,
  param: string,
): Promise<{ status: number; body: unknown } | BatchRefusal> {
  // The call's one TikTok answer covers the TikTok entries without their own,
  // and never two TikTok accounts (`campaignTikTokSettings`).
  const defaulted = snaps.filter((snap, i): snap is DocumentSnapshot => snap !== null && entries[i].tiktokSettings === undefined);
  const spread = campaignTikTokSettings(defaulted, defaultTikTok, 'batch');
  if (!spread.ok) return { ok: false, code: 'invalid_option', message: spread.message, param: 'tiktokSettings' };

  const planned: BatchEntry[] = entries.map((entry, i) => ({
    postId: entry.postId,
    post: snaps[i]?.data() as Json | undefined,
    ...(isNextSlot(entry.scheduledFor) ? {} : { scheduledFor: entry.scheduledFor }),
  }));
  const plan = planBatch(planned);

  const runEntry = async (i: number, movingAfter: string[]): Promise<EntryOutcome<PostResultRow>> => {
    const entry = entries[i];
    const snap = snaps[i];
    if (!snap) return { row: missingPostRow(entry.postId), done: false };
    const post = snap.data() as Json;

    let at: Date;
    let slot: unknown;
    if (isNextSlot(entry.scheduledFor)) {
      const next = await resolveNextSlot({
        workspaceId: String(post.workspaceId ?? ''),
        accountId: typeof post.accountId === 'string' ? post.accountId : undefined,
        platform: typeof post.platform === 'string' ? post.platform : undefined,
        postId: snap.id,
        fallback: true,
      });
      if (!next.ok) {
        return { row: rejected(snap, next.code === 'no_free_slot' ? 'no_free_slot' : 'no_posting_slots', next.message), done: false };
      }
      at = next.at;
      slot = next.fallback ? { ...next.slot, fallback: next.fallback } : next.slot;
    } else {
      const when = await parseScheduledFor({ scheduledFor: entry.scheduledFor }, ownerId);
      if (!when.ok) return { row: rejected(snap, when.code, when.message), done: false };
      at = when.at;
    }

    const row = await sendRow(
      snap,
      {
        kind: 'schedule',
        at,
        tiktokSettings: entry.tiktokSettings ?? spread.settings?.[snap.id],
        actorId: ownerId,
        ...(movingAfter.length ? { movingPostIds: movingAfter } : {}),
      },
      ownerId,
      'api.v1.posts.schedule_batch',
    );
    if (row.status !== 'accepted') return { row, done: false };
    return { row: { ...row, scheduledFor: at.toISOString(), ...(slot ? { slot } : {}) }, done: true };
  };

  const rows = await runBatch(
    planned,
    plan,
    runEntry,
    (i, refused) => layoutRow(snaps[i]!, refused),
    (error) => reportServerError(error, 'api.v1.posts.schedule_batch_layout', { distinctId: ownerId }),
  );
  return batchAnswer(rows, null, param);
}
