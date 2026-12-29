/**
 * What the browser may know about the signed-in user's special access: the
 * decisions, never the lists behind them (#2891). The lists (internal
 * accounts, the dev allowlist, testers) are read only on the server
 * (`access-lists.ts`, `user-access.ts`); the browser gets these flags from
 * GET /api/user/access, through `useAuth().access`.
 */
export interface AccessFlags {
  /** May use this deployment. Always true on prd; on dev, the allowlist. */
  allowed: boolean
  /** An internal account: the browser opts it out of analytics on prd. */
  internal: boolean
  /** The gated platforms (`gated.ts`) this user may see and connect. */
  gatedPlatforms: string[]
  /** May still connect a platform held as "coming soon" (`connect-intent.ts`). */
  comingSoonExempt: boolean
  /**
   * Where this user's first comment is actually posted (#2992). Instagram,
   * Facebook and Threads need Meta's comment permissions and YouTube needs
   * Google's (`meta-comments-scopes.ts`, `youtube-scopes.ts`); where the
   * user's access lacks them the publish skips the comment, so the composer
   * says so instead of offering a box whose text never goes out.
   */
  firstCommentPlatforms: string[]
  /** The "Ready for YouTube" page is on in this deployment (`youtube-uploads/switch.ts`). */
  youtubePage: boolean
}

/** Platforms whose first comment needs no gated permission. */
export const FIRST_COMMENT_OPEN_PLATFORMS = ['linkedin', 'bluesky', 'mastodon']

/**
 * The `firstCommentPlatforms` entry an account is looked up by: its platform,
 * except an Instagram account connected through Unified Login, whose comment
 * permission (`instagram_manage_comments`) is gated differently from
 * Instagram Login's (#3283).
 */
export function firstCommentAccessKey(account: { platform: string; loginType?: string | null }): string {
  const platform = account.platform.toLowerCase()
  return platform === 'instagram' && account.loginType === 'unified_login' ? 'instagram:unified_login' : platform
}

/** Before the flags arrive, or when they cannot: nothing special. */
export const DEFAULT_ACCESS_FLAGS: AccessFlags = {
  allowed: true,
  internal: false,
  gatedPlatforms: [],
  comingSoonExempt: false,
  firstCommentPlatforms: FIRST_COMMENT_OPEN_PLATFORMS,
  youtubePage: false,
}
