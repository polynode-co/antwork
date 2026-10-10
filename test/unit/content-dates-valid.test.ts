import fs from 'node:fs'
import path from 'node:path'
import matter from 'gray-matter'

/**
 * `date` and `updated` must be real YYYY-MM-DD dates. On 2026-10-10 a sweep
 * wrote `updated: \"2026-10-10\"` (escaped quotes) into 28 posts: the YAML
 * still parsed, so content-frontmatter-parses passed, but the value was the
 * string `\"2026-10-10\"` and every page showed an invalid date.
 */
const ROOT = path.join(process.cwd(), 'content')
const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name)
    return e.isDirectory() ? walk(full) : /\.mdx?$/.test(e.name) ? [full] : []
  })

describe('content dates', () => {
  it.each(walk(ROOT).map((f) => [path.relative(ROOT, f)]))('%s has valid date fields', (rel) => {
    const { data } = matter(fs.readFileSync(path.join(ROOT, rel), 'utf8'))
    for (const key of ['date', 'updated']) {
      const v = data[key]
      if (v === undefined) continue
      const s = v instanceof Date ? v.toISOString().slice(0, 10) : String(v)
      expect(s).toMatch(/^\d{4}-\d{2}-\d{2}/)
      expect(Number.isNaN(new Date(s).getTime())).toBe(false)
    }
  })
})
