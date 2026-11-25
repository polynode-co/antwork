/**
 * Which URLs have a Markdown twin (#3295), and how a request asks for one.
 *
 * The rule is the sitemap's: a page that is in the sitemap has a twin at
 * `<page>.md` (and answers `Accept: text/markdown`), and a page that is not
 * does not. The sitemap (`next-sitemap.config.js`) lists the public pages
 * under `src/app/[locale]/(public)/` plus the blog, compare and automate
 * pages, in en and es; `page-markdown-paths.test.ts` holds every one of its
 * URLs to `isMarkdownPage`, so a new section of the sitemap without a twin
 * fails there.
 *
 * Left out on purpose, although the sitemap lists them:
 *   - `/setup`: `/setup.md` is already its own route (`app/setup.md`), the
 *     setup prompt written for agents;
 *   - `/live`: a live feed, not a page with content of its own.
 *
 * Everything private or unindexable (the signed-in app, sign-in, OAuth,
 * connect, client links, the API) is outside this list, so it has no twin.
 * In prd a page that serves `noindex` gets none either (`route.ts`).
 */

/** The header the twin's own loopback fetch carries, so the proxy never answers it with Markdown. */
export const PAGE_MARKDOWN_FETCH_HEADER = 'x-antwork-page-markdown'

/** Where `src/proxy.ts` sends a request for a twin, with the page in PAGE_MARKDOWN_PATH_HEADER. */
export const PAGE_MARKDOWN_ROUTE = '/api/page-markdown'
export const PAGE_MARKDOWN_PATH_HEADER = 'x-antwork-markdown-page'
/** How the request asked for the twin, set by `src/proxy.ts` beside the page: `suffix` or `accept`. */
export const PAGE_MARKDOWN_VIA_HEADER = 'x-antwork-markdown-via'

export type MarkdownVia = 'suffix' | 'accept'

/** The first path segment of every page with a twin; `''` is the homepage. */
export const MARKDOWN_SECTIONS: readonly string[] = [
  '',
  'about',
  'automate',
  'blog',
  'changelog',
  'compare',
  'contact',
  'data-deletion-request',
  'developers',
  'docs',
  'for',
  'integrations',
  'partners',
  'pricing',
  'privacy',
  'referral-terms',
  'socials',
  'terms',
  'tools',
]

/** In the sitemap, deliberately without a twin (see above). */
export const MARKDOWN_EXCLUDED_SECTIONS: readonly string[] = ['live', 'setup']

const SECTIONS = new Set(MARKDOWN_SECTIONS)
const SEGMENT = /^[a-z0-9][a-z0-9-]*$/

/**
 * Whether `pagePath` (`/pricing`, `/es/docs/limits`, `/`, `/es`) has a
 * Markdown twin. English pages have no prefix (`localePrefix: 'as-needed'`),
 * so `/en/…` is not one: it only redirects.
 */
export function isMarkdownPage(pagePath: string): boolean {
  if (!pagePath.startsWith('/')) return false
  const segments = pagePath.split('/').slice(1)
  if (segments[segments.length - 1] === '') segments.pop()
  if (segments[0] === 'es') segments.shift()
  if (!segments.every((segment) => SEGMENT.test(segment))) return false
  return SECTIONS.has(segments[0] ?? '')
}

/**
 * The page a `.md` URL is the twin of: `/pricing.md` → `/pricing`,
 * `/index.md` → `/`, `/es/index.md` and `/es.md` → `/es`. `null` for a path
 * that does not end in `.md`.
 */
export function pageForMarkdownPath(pathname: string): string | null {
  if (!pathname.endsWith('.md')) return null
  const page = pathname.slice(0, -'.md'.length)
  if (page === '/index' || page === '') return '/'
  if (page === '/es/index') return '/es'
  return page
}

/**
 * The `.md` path of a page's twin, the inverse of `pageForMarkdownPath`:
 * `/pricing` → `/pricing.md`, `/` → `/index.md`, `/es` → `/es/index.md`.
 */
export function markdownPathFor(pagePath: string): string {
  const page = pagePath.length > 1 ? pagePath.replace(/\/+$/, '') : pagePath
  if (page === '/' || page === '') return '/index.md'
  if (page === '/es') return '/es/index.md'
  return `${page}.md`
}

/**
 * Whether an `Accept` header asks for Markdown over HTML: `text/markdown` is
 * listed with a quality at least that of `text/html` (and of a bare wildcard,
 * which a browser sends with `text/html` ahead of it). A browser never lists
 * `text/markdown`, so pages keep answering HTML to it.
 */
export function prefersMarkdown(accept: string | null): boolean {
  if (!accept) return false
  const quality = new Map<string, number>()
  for (const part of accept.split(',')) {
    const [type, ...params] = part.trim().toLowerCase().split(';')
    const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='))
    const value = q ? Number(q.slice(2)) : 1
    quality.set(type.trim(), Number.isFinite(value) ? value : 0)
  }
  const markdown = quality.get('text/markdown') ?? 0
  if (markdown <= 0) return false
  return markdown >= (quality.get('text/html') ?? 0)
}
