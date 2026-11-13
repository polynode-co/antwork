import rules from './common/platform-rules.json';
import { PLATFORM_TEXT_LIMITS, type Platform } from './common/text-validations';
import { inScopeReview } from '@/lib/socials/scope-review';
import { ACCESS_LISTS } from '@/lib/access-lists';

/**
 * Platforms that work end to end but are not launched: offered only to the
 * people below, invisible to everyone else.
 *
 * `gatedPlatforms` in `platform-rules.json`, so the MCP server (which reads
 * the generated copy) hides the same set from its instructions and platform
 * lists. A platform whose OAuth app lets only its listed test users through,
 * or that is not yet tested on real accounts, goes here.
 *
 * Gated means, for anyone not allowed:
 *  - no connect button (Connections, the first-account step, client links);
 *  - no link in MCP `get_connection_urls` or the REST connect-urls;
 *  - its connect, callback, accounts and select routes refuse;
 *  - no public page, count or list names it (`PUBLIC_PLATFORMS`), and
 *    GET /api/v1/platforms leaves it out.
 * An account already connected keeps publishing like any other.
 *
 * Launching is removing the platform from `gatedPlatforms`.
 */
export const GATED_PLATFORMS: readonly string[] = rules.gatedPlatforms;

/**
 * Who may use a gated platform, by sign-in email. Add a tester to
 * `access_lists` in the infrastructure repo (and as a test user on the platform's
 * side, e.g. the Google consent screen).
 * From `NEXT_PUBLIC_ACCESS_LISTS` (access-lists.ts), so the browser, which
 * hides the button, and the server, which refuses the route, read the same list.
 *
 * The accounts in `scope-review.ts` are allowed by id as well.
 */
export const GATED_PLATFORM_TESTER_EMAILS: ReadonlySet<string> = new Set(ACCESS_LISTS.gatedTesterEmails);

/** The platforms anyone can see: every public page, count and list derives from this. */
export const PUBLIC_PLATFORMS: Platform[] = (Object.keys(PLATFORM_TEXT_LIMITS) as Platform[]).filter(
  (p) => !GATED_PLATFORMS.includes(p)
);

export function isGatedPlatform(platform: string): boolean {
  return GATED_PLATFORMS.includes(platform);
}

/** Whether this user may see and connect the platform. */
export function canUsePlatform(
  platform: string,
  user: { uid?: string | null; email?: string | null } | null | undefined
): boolean {
  if (!isGatedPlatform(platform)) return true;
  if (!user) return false;
  if (inScopeReview(user.uid)) return true;
  return !!user.email && GATED_PLATFORM_TESTER_EMAILS.has(user.email.trim().toLowerCase());
}
