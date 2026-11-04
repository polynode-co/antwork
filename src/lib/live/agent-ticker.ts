import { MCP_CLIENTS } from '@/lib/mcp-install'
import { getPlatformLogo } from '@/lib/platform-utils'
import { log } from '@/lib/log'
import {
  MIN_POSTS_FOR_CHANGE,
  type TickerAction,
  type TickerAgent,
  type TickerSnapshot,
  type TickerTrade,
} from './agent-ticker-types'
import { SAMPLE_TICKER } from './agent-ticker-sample'

/**
 * The landing's Agent Ticker: which AI agents are posting through Antwork,
 * how much, and where, read from PostHog's `$mcp_tool_call` events.
 *
 * - **Agent**: `client_surface` (one label per client, `agent-service/app/
 *   analytics/client_surface.py`) mapped to an MCP_CLIENTS entry for its name
 *   and logo. Surfaces with no entry (`other`, internal tools) are left out.
 * - **Posts**: `result_summary.posts` of successful `create_post` calls, so a
 *   post drafted then scheduled then published counts once.
 * - **Trades**: the latest successful create/schedule/publish calls, with the
 *   networks from `result_summary.posts[].platform`.
 * - **Place**: the person's last browser geo (tool calls are server-side and
 *   carry none). A city only when at least `CITY_MIN_PEOPLE` people used an
 *   agent from it in 30 days, else the country, so a place never points at
 *   one customer.
 *
 * Internal accounts are excluded (`is_internal`). Cached per instance for
 * `CACHE_MS`; PostHog is never in a visitor's request path more than that.
 */

const CACHE_MS = 30_000
const CITY_CACHE_MS = 60 * 60_000
const CITY_MIN_PEOPLE = 3
const TRADES = 24
const TIMEOUT_MS = 8_000

/** `client_surface` → MCP_CLIENTS id. */
const SURFACE_TO_CLIENT: Record<string, string> = {
  claude_code: 'claude-code',
  claude_web: 'claude-desktop',
  claude_mobile: 'claude-desktop',
  chatgpt: 'chatgpt',
  codex: 'codex',
  cursor: 'cursor',
  grok_bot: 'grok-bot',
  vscode: 'vscode',
  antigravity_cli: 'antigravity',
  gemini_cli: 'gemini-cli',
  gemini_app: 'gemini-app',
  openclaw: 'openclaw',
  make: 'make',
  n8n: 'n8n',
  perplexity: 'perplexity',
  mistral: 'le-chat',
}

const ACTION: Record<string, TickerAction> = {
  create_post: 'drafted',
  schedule_post: 'scheduled',
  publish_post: 'published',
}

/** The ticker says "Claude", not "Claude Desktop": the surface is claude.ai and the apps. */
const SHORT_NAME: Record<string, string> = { 'claude-desktop': 'Claude', 'grok-bot': 'Grok' }

function agentFor(surface: unknown): { id: string; name: string; logo: string } | null {
  const id = typeof surface === 'string' ? SURFACE_TO_CLIENT[surface] : undefined
  const meta = id ? MCP_CLIENTS.find((c) => c.id === id) : undefined
  if (!id || !meta) return null
  return { id, name: SHORT_NAME[id] ?? meta.name, logo: meta.logo }
}

interface QueryConfig {
  key: string
  url: string
}

/** Null without POSTHOG_QUERY_API_KEY: a personal key with `query:read` on the prd project. */
function queryConfig(): QueryConfig | null {
  const key = process.env.POSTHOG_QUERY_API_KEY
  if (!key) return null
  const host = (process.env.POSTHOG_API_HOST || 'https://eu.posthog.com').replace(/\/$/, '')
  const project = process.env.POSTHOG_PROJECT_ID
  if (!project) return null
  return { key, url: `${host}/api/projects/${project}/query/` }
}

async function hogql(config: QueryConfig, query: string): Promise<unknown[][]> {
  const res = await fetch(config.url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: { kind: 'HogQLQuery', query }, name: 'agent-ticker' }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: 'no-store',
  })
  if (!res.ok) throw new Error(`PostHog query HTTP ${res.status}`)
  const body = (await res.json()) as { results?: unknown[][] }
  return Array.isArray(body.results) ? body.results : []
}

const POST_TOOLS = "('create_post','schedule_post','publish_post')"
const HUMAN_OK =
  "event = '$mcp_tool_call' AND properties.$mcp_is_error != true AND (properties.is_internal IS NULL OR properties.is_internal != true)"
const POSTS = "toInt(ifNull(JSONExtractInt(properties, 'result_summary', 'posts'), 0))"

const AGENTS_QUERY = `
SELECT properties.client_surface AS s,
  sumIf(${POSTS}, timestamp > now() - INTERVAL 24 HOUR) AS cur,
  sumIf(${POSTS}, timestamp <= now() - INTERVAL 24 HOUR) AS prev
FROM events
WHERE ${HUMAN_OK} AND properties.$mcp_tool_name = 'create_post' AND timestamp > now() - INTERVAL 48 HOUR
GROUP BY s ORDER BY cur DESC LIMIT 30`

const TRADES_QUERY = `
SELECT timestamp, properties.client_surface, properties.$mcp_tool_name,
  JSONExtractKeys(properties, 'result_summary', 'posts[]', 'platform'), ${POSTS},
  person.properties.$geoip_city_name, person.properties.$geoip_country_name
FROM events
WHERE ${HUMAN_OK} AND properties.$mcp_tool_name IN ${POST_TOOLS} AND timestamp > now() - INTERVAL 24 HOUR
ORDER BY timestamp DESC LIMIT ${TRADES * 4}`

const CITIES_QUERY = `
SELECT person.properties.$geoip_city_name AS city
FROM events
WHERE ${HUMAN_OK} AND timestamp > now() - INTERVAL 30 DAY AND city IS NOT NULL
GROUP BY city HAVING count(DISTINCT person_id) >= ${CITY_MIN_PEOPLE} LIMIT 5000`

let cities: { at: number; set: Set<string> } | null = null

async function busyCities(config: QueryConfig): Promise<Set<string>> {
  if (cities && Date.now() - cities.at < CITY_CACHE_MS) return cities.set
  const rows = await hogql(config, CITIES_QUERY)
  cities = { at: Date.now(), set: new Set(rows.map((r) => String(r[0]))) }
  return cities.set
}

export function percentChange(cur: number, prev: number): number | null {
  if (cur < MIN_POSTS_FOR_CHANGE || prev < MIN_POSTS_FOR_CHANGE) return null
  return Math.round(((cur - prev) / prev) * 1000) / 10
}

export function toAgents(rows: unknown[][]): TickerAgent[] {
  // Two surfaces can be one client (Claude web and mobile): add them up.
  const sums = new Map<string, { agent: { id: string; name: string; logo: string }; cur: number; prev: number }>()
  for (const [s, cur, prev] of rows) {
    const agent = agentFor(s)
    if (!agent) continue
    const sum = sums.get(agent.id) ?? { agent, cur: 0, prev: 0 }
    sum.cur += Number(cur || 0)
    sum.prev += Number(prev || 0)
    sums.set(agent.id, sum)
  }
  return [...sums.values()]
    .filter((x) => x.cur > 0)
    .map(({ agent, cur, prev }) => ({ ...agent, posts: cur, change: percentChange(cur, prev) }))
    .sort((a, b) => b.posts - a.posts)
}

/**
 * The latest calls as trades. Consecutive calls of one agent, action and
 * place within a minute are one trade (an agent scheduling a week fires
 * several), so the tape shows activity, not one user's burst.
 */
export function toTrades(rows: unknown[][], busy: Set<string>): TickerTrade[] {
  const out: TickerTrade[] = []
  for (const [at, s, tool, nets, n, city, country] of rows) {
    const agent = agentFor(s)
    const action = typeof tool === 'string' ? ACTION[tool] : undefined
    if (!agent || !action) continue
    const place = typeof city === 'string' && busy.has(city) ? city : typeof country === 'string' ? country : null
    const networks = (Array.isArray(nets) ? nets : [])
      .filter((p): p is string => typeof p === 'string')
      .map((id) => ({ id, logo: getPlatformLogo(id) ?? '' }))
      .filter((p) => p.logo)
    const iso = new Date(String(at)).toISOString()
    const prev = out[out.length - 1]
    if (
      prev &&
      prev.agent.id === agent.id &&
      prev.action === action &&
      prev.place === place &&
      Math.abs(new Date(prev.at).getTime() - new Date(iso).getTime()) < 60_000
    ) {
      prev.posts += Number(n || 0)
      for (const net of networks) if (!prev.networks.some((x) => x.id === net.id)) prev.networks.push(net)
      continue
    }
    out.push({ at: iso, agent, action, posts: Number(n || 0), networks, place })
    if (out.length >= TRADES) break
  }
  return out
}

let cache: { at: number; snapshot: TickerSnapshot } | null = null
let inflight: Promise<TickerSnapshot | null> | null = null

/**
 * The current snapshot, or null when there is nothing honest to show (no key
 * in prd, PostHog down with nothing cached). Development without a key gets
 * `SAMPLE_TICKER`, marked `sample`.
 */
export async function getAgentTicker(): Promise<TickerSnapshot | null> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.snapshot
  const config = queryConfig()
  if (!config) {
    return process.env.NODE_ENV === 'production' ? null : { ...SAMPLE_TICKER, generatedAt: new Date().toISOString() }
  }
  inflight ??= (async () => {
    try {
      const [agentRows, tradeRows, busy] = await Promise.all([hogql(config, AGENTS_QUERY), hogql(config, TRADES_QUERY), busyCities(config)])
      const snapshot: TickerSnapshot = {
        agents: toAgents(agentRows),
        trades: toTrades(tradeRows, busy),
        generatedAt: new Date().toISOString(),
        sample: false,
      }
      cache = { at: Date.now(), snapshot }
      return snapshot
    } catch (error) {
      // error-reporting: log-only — PostHog's API (a third party) slow or
      // down: the last snapshot stands in, or the ticker hides itself.
      log.warn('agent ticker query failed', { event: 'agent_ticker_failed', error: error instanceof Error ? error.message : String(error) })
      return cache?.snapshot ?? null
    } finally {
      inflight = null
    }
  })()
  return inflight
}
