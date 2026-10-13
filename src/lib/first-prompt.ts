import type { SocialAccount } from '@/types/database'
import { tokenCanPublish } from '@/lib/socials/account-attention'

export type FirstPromptAccount = Pick<
  SocialAccount,
  'platform' | 'isActive' | 'connectedAt' | 'accountName' | 'accountHandle' | 'tokenHealthStatus'
>

/**
 * Which account the setup-complete prompt is about, or null when the card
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
 * The account is the earliest-connected one that can publish: the first one a
 * user wires up is the one they came for. One whose token has expired or needs
 * reconnecting is skipped, since a prompt that drafts for an account that
 * cannot post leads nowhere; `isActive` alone does not say that, because an
 * expired account stays active until someone disconnects it. With no account
 * able to publish there is no card, and the reconnect banner is the next step.
 *
 * The card names the account, not just the platform: with a personal profile
 * and a company page connected, "LinkedIn" leaves the AI asking which.
 */
export function firstPromptAccount<A extends FirstPromptAccount>({
  aiConnected,
  accounts,
  postsKnown,
  postCount,
}: {
  /** A client is actually connected. Saying "I won't use an AI" does not count. */
  aiConnected: boolean
  accounts: ReadonlyArray<A>
  postsKnown: boolean
  postCount: number
}): A | null {
  if (!aiConnected || !postsKnown || postCount > 0) return null
  const active = accounts.filter((a) => a.isActive !== false && tokenCanPublish(a.tokenHealthStatus))
  if (active.length === 0) return null
  const first = active.reduce((a, b) => (time(b.connectedAt) < time(a.connectedAt) ? b : a))
  return first
}

function time(d: Date | undefined): number {
  const t = d instanceof Date ? d.getTime() : NaN
  return Number.isNaN(t) ? Number.POSITIVE_INFINITY : t
}
