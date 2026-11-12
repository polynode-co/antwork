import { FieldPath } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import type { UserTag } from '@/types/database';
import { instagramMediaTags, normalizeInstagramUsername } from './user-tags';

/**
 * Instagram handles that Instagram refused to tag for one account, so the next
 * post tagging them is refused at draft and schedule time instead of failing
 * at publish.
 *
 * Instagram answers a tag it cannot apply with 400, code 110, subcode 2207018,
 * "Invalid user id" (localised `error_user_msg`, e.g. "No se puede acceder a
 * los siguientes usuarios"): the account was renamed or deleted, is private, or
 * does not allow tags. Nothing can check a handle beforehand: Business
 * Discovery answers for Business and Creator accounts only (`tag-lookup.ts`),
 * and a public personal account can still be tagged. So the refusal itself is
 * the evidence: prd 2026-11-11..12, three scheduled posts on one account
 * tagging the same handle failed one after another.
 *
 * Stored on the social account as `{ [username]: ISO time refused }`. A handle
 * is held for `HOLD_MS` only, because the fix is often on Instagram (the
 * account goes public again), and recorded only when the failed post tagged
 * exactly one handle: with several, Instagram's message does not say which.
 */

export const UNTAGGABLE_FIELD = 'instagramUntaggableUsernames';
export const HOLD_MS = 7 * 24 * 60 * 60 * 1000;
export const INSTAGRAM_TAG_UNAVAILABLE = 'instagram_tag_unavailable';

export type UntaggableUsernames = Record<string, string>;

/** The handle to record from a post whose tags Instagram refused, or null when it cannot be told. */
export function refusedUsername(tags: readonly UserTag[] | undefined): string | null {
  const usernames = new Set(
    instagramMediaTags(tags ? [...tags] : [])
      .map((tag) => normalizeInstagramUsername(tag.username))
      .filter((u): u is string => u !== null),
  );
  return usernames.size === 1 ? [...usernames][0] : null;
}

/** The handles still held at `now`. */
export function heldUsernames(recorded: unknown, now = Date.now()): Set<string> {
  const out = new Set<string>();
  if (!recorded || typeof recorded !== 'object') return out;
  for (const [username, at] of Object.entries(recorded as Record<string, unknown>)) {
    const time = typeof at === 'string' ? Date.parse(at) : NaN;
    if (Number.isFinite(time) && now - time < HOLD_MS) out.add(username);
  }
  return out;
}

/**
 * The refusal for a post that tags a held handle, or null. Pure: the caller
 * reads the account's record.
 */
export function untaggableTagProblem(
  tags: unknown,
  held: ReadonlySet<string>,
  postId?: string | null,
): Record<string, unknown> | null {
  if (!held.size || !Array.isArray(tags)) return null;
  const blocked: string[] = [];
  for (const tag of instagramMediaTags(tags as UserTag[])) {
    const username = normalizeInstagramUsername(tag.username);
    if (username && held.has(username) && !blocked.includes(username)) blocked.push(username);
  }
  if (!blocked.length) return null;
  const handles = blocked.map((u) => `@${u}`).join(', ');
  return {
    error: INSTAGRAM_TAG_UNAVAILABLE,
    message:
      `Instagram refused to tag ${handles} on this account's last post, so this one would fail the same way. ` +
      'That account was renamed or deleted, is private, or does not allow tags. ' +
      'Remove the tag or correct the username, then send the post again.',
    platform: 'instagram',
    usernames: blocked,
    postId: postId ?? null,
  };
}

/** The account's recorded handles. An unreadable doc holds none: the publisher decides again. */
export async function readHeldUsernames(accountId: string): Promise<Set<string>> {
  try {
    const snap = await getAdminDb().collection('social_accounts').doc(accountId).get();
    return heldUsernames(snap.data()?.[UNTAGGABLE_FIELD]);
  } catch (error) {
    // error-reporting: log-only — an early courtesy check; the publisher refuses the same post with its own call
    console.warn('[instagram untaggable] account read failed:', error instanceof Error ? error.message : error);
    return new Set();
  }
}

/** Record a handle Instagram refused to tag for this account. Best-effort. */
export async function recordUntaggableUsername(accountId: string, username: string): Promise<void> {
  try {
    await getAdminDb()
      .collection('social_accounts')
      .doc(accountId)
      // A FieldPath, not a dotted string: Instagram usernames contain dots.
      .update(new FieldPath(UNTAGGABLE_FIELD, username), new Date().toISOString());
  } catch (error) {
    // error-reporting: log-only — a courtesy for the next post; this post's failure is recorded by the caller
    console.warn('[instagram untaggable] could not record', username, error instanceof Error ? error.message : error);
  }
}
