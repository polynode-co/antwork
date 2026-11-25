import { isMarkdownPage, markdownPathFor } from './paths'

/**
 * `/sitemap.md`: every Markdown twin's URL in one list (#3378), for agents
 * that read `llms.txt` and want the whole site as Markdown.
 *
 * Built from the sitemap itself (`public/sitemap.xml`, written by next-sitemap
 * at build), so it lists exactly the pages the sitemap does that have a twin,
 * and cannot drift from it. The `.md` URLs stay out of `sitemap.xml`: there the
 * HTML page is the one to index, and each twin names it as canonical.
 */

const ORIGIN = 'https://antwork.io'

/** The page paths a sitemap.xml lists: `/pricing`, `/es/docs/limits`, `/` for the homepage. */
export function sitemapPaths(xml: string): string[] {
  const paths: string[] = []
  for (const match of xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) {
    let loc: URL
    try {
      loc = new URL(match[1])
    } catch {
      // error-reporting: log-only — a malformed <loc> is skipped, the rest of the list still serves
      continue
    }
    const page = loc.pathname.length > 1 ? loc.pathname.replace(/\/+$/, '') : '/'
    paths.push(page)
  }
  return paths
}

/** The Markdown document: English pages first, then Spanish, each in sitemap order. */
export function buildMarkdownSitemap(pagePaths: readonly string[]): string {
  const pages = [...new Set(pagePaths)].filter(isMarkdownPage)
  const spanish = (page: string) => page === '/es' || page.startsWith('/es/')
  const line = (page: string) => `- [${page}](${ORIGIN}${markdownPathFor(page)})`
  const en = pages.filter((page) => !spanish(page))
  const es = pages.filter(spanish)
  return [
    '# Antwork pages as Markdown',
    '',
    `> Every page in the sitemap (${ORIGIN}/sitemap.xml) that has a Markdown version, at its \`.md\` URL. ` +
      'Each one is also served to `Accept: text/markdown` at the page URL itself, and names the HTML page as canonical.',
    '',
    `An overview for LLMs is ${ORIGIN}/llms.txt; the whole product in one file is ${ORIGIN}/llms-full.txt.`,
    '',
    '## English',
    '',
    ...(en.length ? en.map(line) : ['(none listed)']),
    '',
    '## Español',
    '',
    ...(es.length ? es.map(line) : ['(none listed)']),
    '',
  ].join('\n')
}
