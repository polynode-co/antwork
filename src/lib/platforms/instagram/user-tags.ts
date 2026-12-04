import type { UserTag } from '@/types/database';

/**
 * People tagged ON an Instagram post's media (`user_tags`), as opposed to
 * @mentions in the caption.
 *
 * What Instagram takes, per container (IG User Media reference):
 * - image (feed or carousel item): `{username, x, y}`, x/y required, 0–1 from
 *   the left/top edge;
 * - story (image or video): `{username}` with x/y optional (since 2025-07);
 * - reel: `{username}`, no position;
 * - a video inside a carousel: not documented, so nothing is sent.
 * Tagged accounts must be public; Instagram refuses the container otherwise.
 *
 * A tag's `mediaIndex` says which image of a carousel it sits on; a tag
 * without one belongs to the first.
 */

export type InstagramTagTarget = 'image' | 'story' | 'reel';

export interface InstagramUserTagPayload {
  username: string;
  x?: number;
  y?: number;
}

const USERNAME = /^[a-z0-9._]{1,30}$/;

/** `@Some.User ` → `some.user`, or null when it cannot be an Instagram username. */
export function normalizeInstagramUsername(raw: string): string | null {
  const username = raw.trim().replace(/^@/, '').toLowerCase();
  return USERNAME.test(username) ? username : null;
}

/**
 * Is this a person tagged on the media? `type: "photo_tag"`, or a bare
 * `{username}` with no type (an AI often leaves the type out): Instagram has
 * no other tag kind, its caption `@handles` link by themselves. A LinkedIn
 * company or person tag (`company`, `platformId`) and a `mention` are not.
 */
export function isInstagramPeopleTag(tag: UserTag): boolean {
  if (tag.platform && tag.platform !== 'instagram') return false;
  if (tag.type === 'photo_tag') return true;
  if (tag.type) return false;
  const loose = tag as UserTag & { company?: unknown; platform_id?: unknown };
  return (
    typeof tag.username === 'string' &&
    tag.username.trim() !== '' &&
    !tag.platformId &&
    !loose.platform_id &&
    !loose.company
  );
}

export function instagramMediaTags(tags: readonly UserTag[] | undefined): UserTag[] {
  return (tags ?? []).filter(isInstagramPeopleTag);
}

const clamp = (n: number) => Math.min(1, Math.max(0, n));

/**
 * The `user_tags` value for one container, or null for none. `mediaIndex` is
 * the item's position in a carousel (0 for a single post).
 */
export function buildInstagramUserTags(
  tags: readonly UserTag[] | undefined,
  target: InstagramTagTarget,
  mediaIndex = 0,
): InstagramUserTagPayload[] | null {
  const out: InstagramUserTagPayload[] = [];
  const seen = new Set<string>();
  for (const tag of instagramMediaTags(tags)) {
    if ((tag.mediaIndex ?? 0) !== mediaIndex) continue;
    const username = normalizeInstagramUsername(tag.username);
    if (!username || seen.has(username)) continue;
    seen.add(username);
    if (target === 'reel') {
      out.push({ username });
    } else if (target === 'story') {
      out.push(
        typeof tag.x === 'number' && typeof tag.y === 'number'
          ? { username, x: clamp(tag.x), y: clamp(tag.y) }
          : { username },
      );
    } else {
      out.push({ username, x: clamp(tag.x ?? 0.5), y: clamp(tag.y ?? 0.5) });
    }
  }
  return out.length > 0 ? out : null;
}
