/**
 * Which AI agent fetched a Markdown twin (#3378), from its user agent. The
 * families are the crawlers and assistants seen on the site; everything else,
 * browsers and scripts included, is `other`. Only the family is kept, never
 * the raw string.
 *
 * Order matters where one token contains another's prefix: `Claude-User` and
 * `ClaudeBot` are separate tokens, and Perplexity ships both `PerplexityBot`
 * and `Perplexity-User`, counted as one family.
 */
export type MarkdownAgent =
  | 'ClaudeBot'
  | 'Claude-User'
  | 'GPTBot'
  | 'OAI-SearchBot'
  | 'ChatGPT-User'
  | 'Perplexity'
  | 'other'

const FAMILIES: ReadonlyArray<[token: string, agent: MarkdownAgent]> = [
  ['claude-user', 'Claude-User'],
  ['claudebot', 'ClaudeBot'],
  ['oai-searchbot', 'OAI-SearchBot'],
  ['chatgpt-user', 'ChatGPT-User'],
  ['gptbot', 'GPTBot'],
  ['perplexity', 'Perplexity'],
]

export function markdownAgentFamily(userAgent: string | null): MarkdownAgent {
  const ua = (userAgent ?? '').toLowerCase()
  for (const [token, agent] of FAMILIES) {
    if (ua.includes(token)) return agent
  }
  return 'other'
}
