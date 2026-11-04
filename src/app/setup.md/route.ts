import { buildSetupMarkdown } from '@/lib/mcp-setup-prompt'

/**
 * `/setup.md`: the setup instructions as plain Markdown, for agents that fetch
 * text rather than a page. `/setup` shows the same text to people. `?lang=es`
 * asks the agent to answer in Spanish, as the Spanish page's prompt does.
 */
export function GET(request: Request): Response {
  const lang = new URL(request.url).searchParams.get('lang') === 'es' ? 'es' : 'en'
  return new Response(buildSetupMarkdown(lang), {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
    },
  })
}
