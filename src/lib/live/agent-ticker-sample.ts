import type { TickerSnapshot } from './agent-ticker-types'

/**
 * Development only, when POSTHOG_QUERY_API_KEY is not set: a made-up snapshot
 * so the landing can be worked on locally. `getAgentTicker` never returns it
 * in production, and the component labels it "sample data".
 */
const ago = (s: number) => new Date(Date.now() - s * 1000).toISOString()
const claude = { id: 'claude-desktop', name: 'Claude', logo: '/claude-logo.png' }
const claudeCode = { id: 'claude-code', name: 'Claude Code', logo: '/claude-code-bot-icon.png' }
const chatgpt = { id: 'chatgpt', name: 'ChatGPT', logo: '/mcp-clients/chatgpt-logo.png' }
const codex = { id: 'codex', name: 'Codex', logo: '/mcp-clients/codex-logo.png' }
const grok = { id: 'grok-bot', name: 'Grok', logo: '/mcp-clients/grok-bot-logo.png' }
const net = (id: string, logo: string) => ({ id, logo })
const ig = net('instagram', '/instagram-logo.svg')
const fb = net('facebook', '/facebook-logo.svg')
const li = net('linkedin', '/linkedin-logo.svg')
const x = net('x', '/x-logo.svg')
const th = net('threads', '/threads-logo.webp')

export const SAMPLE_TICKER: TickerSnapshot = {
  sample: true,
  generatedAt: new Date(0).toISOString(),
  agents: [
    { ...claudeCode, posts: 196, change: 154.5 },
    { ...claude, posts: 179, change: 179.7 },
    { ...chatgpt, posts: 37, change: null },
    { ...codex, posts: 8, change: null },
    { ...grok, posts: 4, change: null },
  ],
  trades: [
    { at: ago(4), agent: chatgpt, action: 'scheduled', posts: 2, networks: [fb, ig], place: 'Montevideo' },
    { at: ago(40), agent: claudeCode, action: 'drafted', posts: 2, networks: [fb, ig], place: 'Dominican Republic' },
    { at: ago(130), agent: chatgpt, action: 'published', posts: 2, networks: [fb, li], place: 'Bangladesh' },
    { at: ago(410), agent: claudeCode, action: 'scheduled', posts: 1, networks: [x], place: 'Sofia' },
    { at: ago(1300), agent: claude, action: 'drafted', posts: 3, networks: [li, x, th], place: 'Spain' },
    { at: ago(2600), agent: chatgpt, action: 'published', posts: 1, networks: [ig], place: 'Brazil' },
  ],
}
