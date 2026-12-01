/**
 * Who fetched a Markdown twin (#3378, #3678), from its user agent. Only the
 * family and its kind are kept, never the raw string.
 *
 * `agent` names the product: an AI assistant fetching for a person, a crawler,
 * or a script's HTTP library. `agent_kind` splits them for charts:
 * - `assistant`: an AI tool fetching because a person asked it to
 * - `crawler`: a search, AI-training or SEO crawler, or another self-declared bot
 * - `client`: a script's HTTP library (curl, python-requests, Go...)
 * - `unknown`: a browser user agent, which a person or an agent driving a
 *   browser can both send, and anything unrecognised
 *
 * The first matching token wins, so a more specific token comes before one it
 * contains: `claude-code` before `claude-user`, `perplexity-user` before
 * `perplexity`, `googleother` before the generic `bot`. Perplexity's and
 * Exa's two agents each keep one family and differ only in kind.
 * Google-Extended is a robots.txt token, never a user agent, so it has no
 * family: Google's AI training reads through Googlebot.
 */
export type MarkdownAgent =
  // AI assistants fetching for a person
  | 'Claude-User'
  | 'Claude Code'
  | 'ChatGPT-User'
  | 'Perplexity'
  | 'Gemini'
  | 'Mistral'
  | 'Copilot'
  | 'Cursor'
  | 'Codex'
  | 'Exa'
  // AI and search crawlers
  | 'ClaudeBot'
  | 'GPTBot'
  | 'OAI-SearchBot'
  | 'Googlebot'
  | 'GoogleOther'
  | 'Bingbot'
  | 'Applebot'
  | 'Meta-ExternalAgent'
  | 'Amazonbot'
  | 'CCBot'
  | 'Bytespider'
  | 'DuckAssistBot'
  | 'KeenableBot'
  | 'SEO crawler'
  | 'other bot'
  // generic HTTP clients
  | 'curl'
  | 'wget'
  | 'python'
  | 'node'
  | 'Go'
  // everything else
  | 'browser'
  | 'other'

export type MarkdownAgentKind = 'assistant' | 'crawler' | 'client' | 'unknown'

export interface MarkdownAgentInfo {
  agent: MarkdownAgent
  agent_kind: MarkdownAgentKind
}

const FAMILIES: ReadonlyArray<[token: RegExp, agent: MarkdownAgent, kind: MarkdownAgentKind]> = [
  // Assistants. Claude Code's fetcher also says Claude-User, so it comes first.
  [/claude-code/, 'Claude Code', 'assistant'],
  [/claude-user/, 'Claude-User', 'assistant'],
  [/chatgpt-user/, 'ChatGPT-User', 'assistant'],
  [/perplexity-user/, 'Perplexity', 'assistant'],
  [/gemini|google-notebooklm/, 'Gemini', 'assistant'],
  [/mistralai-user/, 'Mistral', 'assistant'],
  [/copilot/, 'Copilot', 'assistant'],
  [/cursor/, 'Cursor', 'assistant'],
  [/codex/, 'Codex', 'assistant'],
  // Exa's live fetch for an API caller; its crawler is ExaSearchBot.
  [/exauser/, 'Exa', 'assistant'],

  // Named crawlers.
  [/claudebot/, 'ClaudeBot', 'crawler'],
  [/oai-searchbot/, 'OAI-SearchBot', 'crawler'],
  [/gptbot/, 'GPTBot', 'crawler'],
  [/perplexitybot/, 'Perplexity', 'crawler'],
  [/exasearchbot/, 'Exa', 'crawler'],
  [/googleother/, 'GoogleOther', 'crawler'],
  [/googlebot|google-inspectiontool/, 'Googlebot', 'crawler'],
  [/bingbot|bingpreview/, 'Bingbot', 'crawler'],
  [/applebot/, 'Applebot', 'crawler'],
  [/meta-externalagent|meta-externalfetcher|facebookexternalhit/, 'Meta-ExternalAgent', 'crawler'],
  [/amazonbot/, 'Amazonbot', 'crawler'],
  [/ccbot/, 'CCBot', 'crawler'],
  [/bytespider/, 'Bytespider', 'crawler'],
  [/duckassistbot/, 'DuckAssistBot', 'crawler'],
  [/keenablebot/, 'KeenableBot', 'crawler'],
  [/seo-audit|ahrefs|semrush|dataforseo|barkrowler|mj12bot|dotbot|screaming frog|sitebulb/, 'SEO crawler', 'crawler'],

  // Scripts' HTTP libraries.
  [/^curl\//, 'curl', 'client'],
  [/^wget\//, 'wget', 'client'],
  [/python-requests|python-urllib|python-httpx|aiohttp|^python\//, 'python', 'client'],
  [/node-fetch|undici|axios|^node(\.js)?\b/, 'node', 'client'],
  [/^go-http-client|^go\//, 'Go', 'client'],

  // Any other agent that calls itself a bot, crawler, spider or scanner.
  [/bot\b|bot\/|crawler|spider|scan/, 'other bot', 'crawler'],

  // A browser's user agent: a person, or an agent driving a browser.
  [/^mozilla\/.*(chrome|safari|firefox|gecko)/, 'browser', 'unknown'],
]

export function markdownAgent(userAgent: string | null): MarkdownAgentInfo {
  const ua = (userAgent ?? '').toLowerCase()
  for (const [token, agent, agent_kind] of FAMILIES) {
    if (token.test(ua)) return { agent, agent_kind }
  }
  return { agent: 'other', agent_kind: 'unknown' }
}
