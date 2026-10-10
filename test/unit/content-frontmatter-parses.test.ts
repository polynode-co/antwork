import fs from 'node:fs'
import path from 'node:path'
import matter from 'gray-matter'

/**
 * Every MDX file under content/ must have front matter that parses.
 *
 * A double quote inside a double-quoted YAML string (#1629, an FAQ answer
 * quoting a vendor) made /compare/social-media-mcp-servers answer 500 while
 * the whole unit suite stayed green, because nothing parsed the file outside
 * the page render.
 */
const ROOT = path.join(process.cwd(), 'content')

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return walk(full)
    return /\.mdx?$/.test(entry.name) ? [full] : []
  })
}

describe('content front matter', () => {
  it.each(walk(ROOT).map((f) => [path.relative(ROOT, f)]))('%s parses', (rel) => {
    expect(() => matter(fs.readFileSync(path.join(ROOT, rel), 'utf8'))).not.toThrow()
  })
})
