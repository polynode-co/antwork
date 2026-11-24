import { renderPageMarkdown } from '@/lib/page-markdown/render'
import { PAGE_MARKDOWN_PATH_HEADER } from '@/lib/page-markdown/paths'

/**
 * A public page as Markdown (#3295). Agents reach it as `<page>.md` or by
 * sending `Accept: text/markdown` to the page; `src/proxy.ts` rewrites both
 * here with the page in PAGE_MARKDOWN_PATH_HEADER (`?path=` when called
 * directly). Which pages have a twin is `lib/page-markdown/paths.ts`;
 * anything else is a 404.
 */
export async function GET(request: Request): Promise<Response> {
  const pagePath =
    request.headers.get(PAGE_MARKDOWN_PATH_HEADER) ?? new URL(request.url).searchParams.get('path') ?? ''
  const result = await renderPageMarkdown(pagePath)
  if (result.status === 404) {
    return new Response('Not found\n', {
      status: 404,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=60' },
    })
  }
  return new Response(result.markdown, {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
      Vary: 'Accept',
    },
  })
}
