import { existsSync, readdirSync, statSync } from 'fs'
import { join } from 'path'
import { RELATED, type ToolSlug } from '@/components/tools/related-tools-map'

/**
 * The "More free tools" block (#3509). It used to show the first three tools of
 * one list, so the font generator got no related link from any sibling and
 * crawlers had little to reach it by. The map now picks three per tool;
 * this holds it to pointing at real tools and to leaving none unlinked.
 */

const TOOLS_DIR = join(process.cwd(), 'src/app/[locale]/(public)/tools')
const slugs = Object.keys(RELATED) as ToolSlug[]

/** Every page.tsx under a tool's folder: its hub plus any platform leaves,
 *  which render the same related block as the hub. */
function pagesUnder(dir: string): number {
  let n = existsSync(join(dir, 'page.tsx')) ? 1 : 0
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry)
    if (statSync(p).isDirectory()) n += pagesUnder(p)
  }
  return n
}

const inbound = (target: ToolSlug) =>
  slugs
    .filter((from) => RELATED[from].includes(target))
    .reduce((sum, from) => sum + pagesUnder(join(TOOLS_DIR, from)), 0)

describe('related tools', () => {
  it('has a row for every tool folder, and every row is a real tool', () => {
    const folders = readdirSync(TOOLS_DIR).filter((e) => statSync(join(TOOLS_DIR, e)).isDirectory())
    expect([...slugs].sort()).toEqual(folders.sort())
  })

  it('links three distinct other tools from each tool', () => {
    for (const from of slugs) {
      const to = RELATED[from]
      expect({ from, self: to.includes(from) }).toEqual({ from, self: false })
      expect({ from, distinct: new Set(to).size }).toEqual({ from, distinct: 3 })
    }
  })

  it('leaves no tool without an inbound related link', () => {
    for (const slug of slugs) {
      expect({ slug, linked: inbound(slug) > 0 }).toEqual({ slug, linked: true })
    }
  })

  // The other tools had 9 or more internal links each when the font generator
  // had one; it should not fall back below that.
  it('links the font generator from at least nine pages', () => {
    expect(inbound('font-generator')).toBeGreaterThanOrEqual(9)
  })
})
