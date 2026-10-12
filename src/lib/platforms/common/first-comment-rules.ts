/**
 * The browser-safe half of the first comment: limits, which platforms take one,
 * and reading it off a post. Compose and the post preview import these.
 *
 * Split from `first-comment.ts` because that module also posts the comment,
 * which pulls the LinkedIn and Facebook commenters and `firebase-admin` with
 * it. Imported from a client component, that dragged `fs`, `child_process`
 * and `dns` into the browser bundle and failed the prd build on 2026-10-12.
 * Keep this file free of server imports.
 */
export const FIRST_COMMENT_MAX = {
  linkedin: 1250,
  facebook: 8000,
} as const;

export type FirstCommentPlatform = keyof typeof FIRST_COMMENT_MAX;

/**
 * Built, but switched off until the platform grants what commenting needs.
 * Commenting as a Page takes `pages_manage_engagement`, which the Facebook
 * connect flow does not request yet, so every comment would fail as
 * `missing_permission`. Remove an entry once its permission is requested,
 * approved and users have reconnected.
 */
const AWAITING_PERMISSION: readonly string[] = ['facebook'];

export function supportsFirstComment(platform: string): platform is FirstCommentPlatform {
  return Object.prototype.hasOwnProperty.call(FIRST_COMMENT_MAX, platform) && !AWAITING_PERMISSION.includes(platform);
}

/** This account's first comment, trimmed, or undefined when none was set. */
export function firstCommentFor(platformMetadata: unknown, accountId: string | undefined): string | undefined {
  if (!accountId || !platformMetadata || typeof platformMetadata !== 'object') return undefined;
  const entry = (platformMetadata as Record<string, unknown>)[accountId];
  if (!entry || typeof entry !== 'object') return undefined;
  const text = (entry as { firstComment?: unknown }).firstComment;
  return typeof text === 'string' && text.trim() ? text.trim() : undefined;
}
