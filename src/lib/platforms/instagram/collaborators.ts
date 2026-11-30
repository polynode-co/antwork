import { publishTypeFor } from '@/lib/platforms/common/media-specs';
import { normalizeInstagramUsername } from './user-tags';

/**
 * An Instagram Collab post: up to 3 other accounts invited as co-authors
 * (`platformMetadata[accountId].collaborators`, the `collaborators` setting in
 * `postSettings`, which the composer, the MCP tools and the API all set).
 *
 * What Meta takes (IG User Media reference): `collaborators`, a list of up to 3
 * Instagram usernames, on a feed image, a Reel or a carousel, where it goes on
 * the carousel container; not on a story. Each invited account gets an invite
 * and the post shows on its profile only once it accepts.
 *
 * Meta's reference shows it on graph.facebook.com only and says nothing about
 * graph.instagram.com (Instagram Login), unlike `is_paid_partnership`, which it
 * marks Facebook Login only. So it is sent on both, and a container Meta
 * refuses over it is turned into `COLLABORATORS_REFUSED_MESSAGE` rather than a
 * bare API error.
 */
export const INSTAGRAM_MAX_COLLABORATORS = 3;

export const COLLABORATORS_FIX_HINT =
  'Set platform_options.collaborators to at most 3 Instagram usernames on a feed post, Reel or carousel, ' +
  'or remove it (collaborators: null).';

export const COLLABORATORS_REFUSED_MESSAGE =
  'Instagram refused the collaborators on this post. Check each username is an Instagram account that exists ' +
  'and is not this account itself, or remove the collaborators, then publish again.';

type Normalized = { usernames: string[] } | { problem: string };

/**
 * The usernames as Instagram takes them (`@Some.User` → `some.user`, repeats
 * dropped, blanks ignored), or what is wrong with them. A list of strings, or
 * one string separated by commas or spaces.
 */
export function normalizeCollaborators(value: unknown, key = 'collaborators'): Normalized {
  const raw =
    typeof value === 'string'
      ? value.split(/[\s,]+/)
      : Array.isArray(value) && value.every((v) => typeof v === 'string')
        ? (value as string[])
        : null;
  if (!raw) return { problem: `${key} must be a list of Instagram usernames.` };
  const usernames: string[] = [];
  for (const entry of raw) {
    if (!entry.trim()) continue;
    const username = normalizeInstagramUsername(entry);
    if (!username) {
      return {
        problem: `${key}: ${JSON.stringify(entry.trim())} is not an Instagram username (letters, numbers, . and _, up to 30).`,
      };
    }
    if (!usernames.includes(username)) usernames.push(username);
  }
  if (usernames.length > INSTAGRAM_MAX_COLLABORATORS) {
    return {
      problem: `${key} has ${usernames.length} usernames; Instagram invites at most ${INSTAGRAM_MAX_COLLABORATORS} collaborators per post.`,
    };
  }
  return { usernames };
}

/** The collaborators stored for this account, as given. Empty when none. */
function storedCollaborators(platformMetadata: unknown, accountId: string | null | undefined): unknown {
  if (!accountId || !platformMetadata || typeof platformMetadata !== 'object') return undefined;
  const entry = (platformMetadata as Record<string, unknown>)[accountId];
  if (!entry || typeof entry !== 'object') return undefined;
  return (entry as { collaborators?: unknown }).collaborators;
}

/** The usernames to send for this account: valid ones only, at most 3. Empty when none. */
export function collaboratorsFor(platformMetadata: unknown, accountId: string | null | undefined): string[] {
  const stored = storedCollaborators(platformMetadata, accountId);
  if (stored === undefined || stored === null) return [];
  const result = normalizeCollaborators(stored);
  return 'usernames' in result ? result.usernames : [];
}

/**
 * Why this Instagram post cannot go out with its collaborators, or null: more
 * than 3, a name that is not a username, or a story, which takes none. Checked
 * at draft, schedule and publish time (`post-readiness.ts`), so a value written
 * before these rules, or straight to the document, is refused before Meta is.
 */
export function instagramCollaboratorsProblem(post: {
  platform?: string | null;
  accountId?: string | null;
  platformMetadata?: unknown;
  id?: string | null;
}): Record<string, unknown> | null {
  if ((post.platform || '').toLowerCase() !== 'instagram' || !post.accountId) return null;
  const stored = storedCollaborators(post.platformMetadata, post.accountId);
  if (stored === undefined || stored === null) return null;
  const result = normalizeCollaborators(stored);
  const refusal = (message: string) => ({
    error: 'invalid_option',
    setting: 'collaborators',
    message: `Instagram: ${message}`,
    platform: 'instagram',
    postId: post.id ?? null,
    howToFix: COLLABORATORS_FIX_HINT,
  });
  if ('problem' in result) return refusal(result.problem);
  if (result.usernames.length && publishTypeFor(post.platformMetadata, post.accountId) === 'story') {
    return refusal(
      'a story cannot have collaborators. Publish it as a feed post or Reel (publishType "timeline"), or remove the collaborators.'
    );
  }
  return null;
}

/** Does Meta's container error say it was the collaborators it refused? */
export function isCollaboratorsRefusal(errorText: string): boolean {
  return /collaborat/i.test(errorText);
}
