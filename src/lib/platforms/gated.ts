import rules from './common/platform-rules.json';
import { PLATFORM_TEXT_LIMITS, type Platform } from './common/text-validations';
import type { AccessFlags } from '@/lib/access/flags';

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

/** The platforms anyone can see: every public page, count and list derives from this. */
export const PUBLIC_PLATFORMS: Platform[] = (Object.keys(PLATFORM_TEXT_LIMITS) as Platform[]).filter(
  (p) => !GATED_PLATFORMS.includes(p)
);

export function isGatedPlatform(platform: string): boolean {
  return GATED_PLATFORMS.includes(platform);
}

/**
 * Whether the signed-in user may see and connect the platform, from the flags
 * the server decided (`useAuth().access`). Who the testers are is server only:
 * `canUsePlatformForUser` in `gated-server.ts`.
 */
export function canUsePlatform(platform: string, access: Pick<AccessFlags, 'gatedPlatforms'> | null | undefined): boolean {
  if (!isGatedPlatform(platform)) return true;
  return !!access && access.gatedPlatforms.includes(platform);
}
