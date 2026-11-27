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
 * account goes public again). Which handle is recorded: the post's own tagged
 * handles that Instagram's `error_user_msg` names ("...: handle"), or, with no
 * message to read, the post's handle when it tagged exactly one. A post
 * tagging several handles was never held before (prd 2026-11-26..27: a
 * carousel tagging several failed, and two later posts tagging the named one
 * were accepted and failed the same way).
 */

export const UNTAGGABLE_FIELD = 'instagramUntaggableUsernames';
export const HOLD_MS = 7 * 24 * 60 * 60 * 1000;
export const INSTAGRAM_TAG_UNAVAILABLE = 'instagram_tag_unavailable';

export type UntaggableUsernames = Record<string, string>;

/** Instagram's `error_user_msg` from a publish error, decoded, or null. */
function errorUserMessage(errorMessage: string): string | null {
  const match = errorMessage.match(/"error_user_msg"\s*:\s*("(?:[^"\\]|\\.)*")/);
  if (!match) return null;
  try {
    const decoded: unknown = JSON.parse(match[1]);
    return typeof decoded === 'string' ? decoded : null;
  } catch {
    // error-reporting: log-only — a malformed message names no handle; the caller falls back to the post's own tags
    return null;
  }
}

/** Whether `text` holds `username` as a whole handle, not inside a longer one. */
function namesHandle(text: string, username: string): boolean {
  let from = 0;
  for (;;) {
    const at = text.indexOf(username, from);
    if (at < 0) return false;
    const before = at > 0 ? text[at - 1] : '';
    const after = text[at + username.length] ?? '';
    if (!/[a-z0-9._]/.test(before) && !/[a-z0-9._]/.test(after)) return true;
    from = at + 1;
  }
}

/**
 * The handles to record from a post whose tags Instagram refused: the post's
 * tagged handles that `error_user_msg` names (it lists the refused ones after
 * a localised "...:"), else the post's handle when it tagged exactly one.
 * Empty when it cannot be told.
 */
export function refusedUsernames(tags: readonly UserTag[] | undefined, errorMessage = ''): string[] {
  const usernames = [
    ...new Set(
      instagramMediaTags(tags ? [...tags] : [])
        .map((tag) => normalizeInstagramUsername(tag.username))
        .filter((u): u is string => u !== null),
    ),
  ];
  const userMessage = errorUserMessage(errorMessage)?.toLowerCase();
  if (userMessage) {
    // The handles follow the localised lead-in ("No se puede acceder a los siguientes usuarios: x").
    const colon = userMessage.indexOf(':');
    const list = colon >= 0 ? userMessage.slice(colon + 1) : userMessage;
    const named = usernames.filter((u) => namesHandle(list, u));
    if (named.length) return named;
  }
  return usernames.length === 1 ? usernames : [];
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

/** Record the handles Instagram refused to tag for this account, in one write. Best-effort. */
export async function recordUntaggableUsernames(accountId: string, usernames: readonly string[]): Promise<void> {
  if (!usernames.length) return;
  const at = new Date().toISOString();
  // FieldPaths, not dotted strings: Instagram usernames contain dots.
  const [first, ...rest] = usernames.map((u) => new FieldPath(UNTAGGABLE_FIELD, u));
  try {
    await getAdminDb()
      .collection('social_accounts')
      .doc(accountId)
      .update(first, at, ...rest.flatMap((path) => [path, at]));
  } catch (error) {
    // error-reporting: log-only — a courtesy for the next post; this post's failure is recorded by the caller
    console.warn('[instagram untaggable] could not record', usernames.join(', '), error instanceof Error ? error.message : error);
  }
}
