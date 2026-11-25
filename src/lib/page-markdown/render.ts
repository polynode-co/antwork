import { siteConfig } from '@/lib/seo'
import { pageHtmlToMarkdown, type PageMarkdownParts } from './html-to-markdown'
import { isMarkdownPage, PAGE_MARKDOWN_FETCH_HEADER } from './paths'

/**
 * A page's Markdown twin, built from the page itself: the server fetches its
 * own HTML for `pagePath` over loopback and converts it
 * (`html-to-markdown.ts`). The twin therefore says exactly what the page says
 * (prices from `PLANS`, limits from the constants the server enforces, docs
 * from their messages) without a second copy to keep in step.
 *
 * Loopback rather than the public origin: Cloud Run's container listens on
 * `PORT` (3000, `Dockerfile`), and going out through the load balancer to
 * fetch a page the same instance can render would cost a round trip and, on
 * dev, IAP.
 */

function loopbackOrigin(): string {
  return `http://127.0.0.1:${process.env.PORT || 3000}`
}

function noindex(html: string): boolean {
  const robots = /<meta[^>]+name="robots"[^>]*>/i.exec(html)?.[0] ?? ''
  return /content="[^"]*noindex/i.test(robots)
}

/** The HTML page's canonical URL: the one it declares, else its own URL on the site. */
export function canonicalUrlOf(parts: PageMarkdownParts, pagePath: string): string {
  return parts.canonical ?? `${siteConfig.url}${pagePath === '/' ? '' : pagePath}`
}

/** The Markdown document: front matter with the canonical URL, then the content. */
export function assembleMarkdown(parts: PageMarkdownParts, pagePath: string): string {
  const canonical = canonicalUrlOf(parts, pagePath)
  const front = [
    '---',
    ...(parts.title ? [`title: ${JSON.stringify(parts.title)}`] : []),
    ...(parts.description ? [`description: ${JSON.stringify(parts.description)}`] : []),
    `canonical: ${canonical}`,
    '---',
  ].join('\n')
  const body = /^# /m.test(parts.body) || !parts.title ? parts.body : `# ${parts.title}\n\n${parts.body}`
  return `${front}\n\n${body}\n`
}

/** `canonical` is the HTML page's, for the twin's `Link: rel="canonical"` header. */
export type PageMarkdownResult = { status: 200; markdown: string; canonical: string } | { status: 404 }

export async function renderPageMarkdown(pagePath: string): Promise<PageMarkdownResult> {
  if (!isMarkdownPage(pagePath)) return { status: 404 }
  const response = await fetch(`${loopbackOrigin()}${pagePath}`, {
    headers: { Accept: 'text/html', [PAGE_MARKDOWN_FETCH_HEADER]: '1' },
    redirect: 'manual',
    cache: 'no-store',
  })
  // A redirect (a retired URL, a locale move) or a missing page has no twin of its own.
  if (response.status !== 200) return { status: 404 }
  const html = await response.text()
  // Only prd's noindex means "not for search": dev and local mark every page noindex.
  if (process.env.NEXT_PUBLIC_ENV === 'prd' && noindex(html)) return { status: 404 }
  const parts = pageHtmlToMarkdown(html, { origin: siteConfig.url })
  return { status: 200, markdown: assembleMarkdown(parts, pagePath), canonical: canonicalUrlOf(parts, pagePath) }
}
