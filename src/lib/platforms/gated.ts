import rules from './common/platform-rules.json';
import { PLATFORM_TEXT_LIMITS, type Platform } from './common/text-validations';
import { inScopeReview } from '@/lib/socials/scope-review';

/**
 * Platforms that work end to end but are not launched: offered only to the
 * people below, invisible to everyone else.
 *
 * `gatedPlatforms` in `platform-rules.json`, so the MCP server (which reads
 * the generated copy) hides the same set from its instructions and platform
 * lists. Google Business Profile is here because its OAuth consent screen
 * lets only the test users listed on it through, so offering
 * the button to anyone else is a connect that fails on Google's screen.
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
 * Who may use a gated platform, by sign-in email. Add a tester here (and as a
 * test user on the platform's side, e.g. the Google consent screen) in a PR.
 * A constant rather than an env var so the browser, which hides the button,
 * and the server, which refuses the route, read the same list.
 *
 * The accounts in `scope-review.ts` are allowed by id as well.
 */
export const GATED_PLATFORM_TESTER_EMAILS: ReadonlySet<string> = new Set([
  'tester-1@example.com',
  'iker.gonzalez@antwork.io',
]);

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
