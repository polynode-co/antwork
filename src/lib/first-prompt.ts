import type { SocialAccount } from '@/types/database'

/**
 * Which platform the setup-complete prompt is about, or null when the card
 * should not show.
 *
 * The card exists for one state: an AI client connected, at least one social
 * account connected, and nothing drafted yet. A new sign-up could sit in exactly that state,
 * with nothing on screen
 * telling them the next move was to go and ask their AI for something. The
 * install panel's own first prompt only appears in the session the client
 * connects, so anyone who came back later never saw one.
 *
 * Every input is something the page already holds (the shared MCP-client poll,
 * the realtime accounts subscription, the workspace's posts), so the rule costs
 * no reads of its own. `postsKnown` keeps it hidden while posts are still
 * loading: a "draft your first post" card flashing at someone with forty posts
 * is worse than no card.
 *
 * The platform is the earliest-connected account's: the first one a user wires
 * up is the one they came for.
 */
export function firstPromptPlatform({
  aiConnected,
  accounts,
  postsKnown,
  postCount,
}: {
  /** A client is actually connected. Saying "I won't use an AI" does not count. */
  aiConnected: boolean
  accounts: ReadonlyArray<Pick<SocialAccount, 'platform' | 'isActive' | 'connectedAt'>>
  postsKnown: boolean
  postCount: number
}): SocialAccount['platform'] | null {
  if (!aiConnected || !postsKnown || postCount > 0) return null
  const active = accounts.filter((a) => a.isActive !== false)
  if (active.length === 0) return null
  const first = active.reduce((a, b) => (time(b.connectedAt) < time(a.connectedAt) ? b : a))
  return first.platform
}

function time(d: Date | undefined): number {
  const t = d instanceof Date ? d.getTime() : NaN
  return Number.isNaN(t) ? Number.POSITIVE_INFINITY : t
}
