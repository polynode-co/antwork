import { readFile } from 'fs/promises'
import path from 'path'
import { buildMarkdownSitemap, sitemapPaths } from '@/lib/page-markdown/markdown-sitemap'

/**
 * `/sitemap.md`: every page's Markdown twin URL, read from the sitemap the
 * build wrote (`public/sitemap.xml`, next-sitemap's postbuild), so the two
 * lists cannot disagree (#3378). `llms.txt` and `robots.txt` point here.
 * Outside `src/proxy.ts` (its matcher skips `sitemap.*`), so neither the
 * locale rewrite nor the `.md` twin rewrite touches it.
 *
 * Read once per instance: the file only changes with a deploy. Never
 * prerendered: `next build` runs before the postbuild that writes the sitemap,
 * so a build-time copy would be of the previous sitemap, or of none.
 */
export const dynamic = 'force-dynamic'

let cached: Promise<string> | null = null

async function load(): Promise<string> {
  let xml = ''
  try {
    xml = await readFile(path.join(process.cwd(), 'public', 'sitemap.xml'), 'utf8')
  } catch {
    // error-reporting: log-only — no sitemap.xml before a build (local dev); the list is then empty, as the sitemap would be
  }
  return buildMarkdownSitemap(sitemapPaths(xml))
}

export async function GET(): Promise<Response> {
  cached ??= load()
  return new Response(await cached, {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  })
}
