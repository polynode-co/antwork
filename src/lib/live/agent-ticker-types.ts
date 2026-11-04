/**
 * The Agent Ticker's snapshot: what `/api/public/agent-ticker` answers and
 * the landing's twin tapes draw. Client-safe: types and constants only.
 *
 * Anonymous by construction. Nothing here can name a person, a workspace,
 * an account or a post: an agent (an MCP client), a network, an action, a
 * place (a city only where enough people are, else a country) and a time.
 */

export type TickerAction = 'drafted' | 'scheduled' | 'published'

export interface TickerAgent {
  /** MCP_CLIENTS id, e.g. `claude-code`. */
  id: string
  name: string
  logo: string
  /** Posts this agent created through Antwork in the last 24h. */
  posts: number
  /** % change vs the 24h before; null when either side is too small to mean anything. */
  change: number | null
}

export interface TickerTrade {
  /** ISO time of the event. */
  at: string
  agent: { id: string; name: string; logo: string }
  action: TickerAction
  /** How many posts the call touched (a post on 2 networks is 2). */
  posts: number
  networks: { id: string; logo: string }[]
  /** "Montevideo" or "Uruguay"; null when unknown. */
  place: string | null
}

export interface TickerSnapshot {
  agents: TickerAgent[]
  trades: TickerTrade[]
  generatedAt: string
  /** True only in development without a PostHog key: made-up figures, labelled as such. */
  sample: boolean
}

/** Below this many posts on either day, a % change is noise and is not shown. */
export const MIN_POSTS_FOR_CHANGE = 20
