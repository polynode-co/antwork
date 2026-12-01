import { renderPageMarkdown } from '@/lib/page-markdown/render'
import { PAGE_MARKDOWN_PATH_HEADER, PAGE_MARKDOWN_VIA_HEADER, type MarkdownVia } from '@/lib/page-markdown/paths'
import { markdownAgent } from '@/lib/page-markdown/agents'
import { captureServer } from '@/lib/server-analytics'
import { EVENTS } from '@/lib/events'
import { log } from '@/lib/log'

/** One fixed, person-less id: these events count agents, not people. */
const PAGE_MARKDOWN_DISTINCT_ID = 'antwork-page-markdown'

/**
 * A public page as Markdown (#3295). Agents reach it as `<page>.md` or by
 * sending `Accept: text/markdown` to the page; `src/proxy.ts` rewrites both
 * here with the page in PAGE_MARKDOWN_PATH_HEADER (`?path=` when called
 * directly). Which pages have a twin is `lib/page-markdown/paths.ts`;
 * anything else is a 404.
 *
 * Every twin names its HTML page as canonical in a `Link` header, so a search
 * engine folds the `.md` URL into the page rather than indexing a duplicate.
 * No `X-Robots-Tag: noindex`: that would also keep AI search from using it.
 *
 * Each serve is logged and counted as `page_markdown_served` (#3378), with
 * how it was asked for, which agent asked and what kind of agent it is
 * (`lib/page-markdown/agents.ts`). Only a 200 counts, so probes for
 * `.md` paths that are not pages (logos, `_next` chunks) stay out of it.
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

  const served = {
    path: pagePath,
    locale: pagePath === '/es' || pagePath.startsWith('/es/') ? 'es' : 'en',
    via: (request.headers.get(PAGE_MARKDOWN_VIA_HEADER) === 'accept' ? 'accept' : 'suffix') satisfies MarkdownVia,
    ...markdownAgent(request.headers.get('user-agent')),
  }
  log.info('page markdown served', { scope: 'page_markdown', event: EVENTS.PAGE_MARKDOWN_SERVED, ...served })
  await captureServer(PAGE_MARKDOWN_DISTINCT_ID, EVENTS.PAGE_MARKDOWN_SERVED, {
    ...served,
    $process_person_profile: false,
    // The server's own address is all PostHog would see; no location to infer.
    $geoip_disable: true,
  })

  return new Response(result.markdown, {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
      Link: `<${result.canonical}>; rel="canonical"`,
      Vary: 'Accept',
    },
  })
}
