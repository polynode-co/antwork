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
}

/** Before the flags arrive, or when they cannot: nothing special. */
export const DEFAULT_ACCESS_FLAGS: AccessFlags = {
  allowed: true,
  internal: false,
  gatedPlatforms: [],
  comingSoonExempt: false,
}
