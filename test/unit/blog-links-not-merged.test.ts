import fs from 'node:fs'
import path from 'node:path'

/**
 * A readable post must not link to a post that `retired.json` merged away.
 * The merged slug 308s to its target, so the link costs a hop at best and,
 * when the target is the page you are on, sends the reader back to where
 * they already are (seven of those on 2026-10-10).
 */
const ROOT = path.join(process.cwd(), 'content/blog')
const retired = JSON.parse(fs.readFileSync(path.join(ROOT, 'retired.json'), 'utf8')) as Record<
  string,
  { merged?: Record<string, string> }
>

describe('blog links', () => {
  for (const locale of ['en', 'es']) {
    const merged = retired[locale]?.merged ?? {}
    const prefix = locale === 'es' ? '/es/blog/' : '/blog/'
    const files = fs.readdirSync(path.join(ROOT, locale)).filter((f) => f.endsWith('.mdx'))
    it.each(files.filter((f) => !merged[f.replace(/\.mdx$/, '')]))(`${locale}/%s links no merged post`, (file) => {
      const body = fs.readFileSync(path.join(ROOT, locale, file), 'utf8')
      const hits = Object.keys(merged).filter((slug) => new RegExp(`${prefix}${slug}(?=[)#"'\\s])`).test(body))
      expect(hits).toEqual([])
    })
  }
})
