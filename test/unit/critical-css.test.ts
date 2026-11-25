/**
 * The CSS public pages inline in their <head> (#3355): `globals.css` compiled
 * with Tailwind scanning only what a public page can render
 * (scripts/critical-css/). It replaced a render-blocking stylesheet request, so
 * it must hold what the pages draw, and stay small enough to be worth inlining.
 */
import fs from 'fs'
import path from 'path'

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { publicSourceFiles } = require('../../scripts/critical-css/public-sources.cjs') as {
  publicSourceFiles: () => string[]
}
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { buildCriticalCss } = require('../../scripts/critical-css/loader.cjs') as {
  buildCriticalCss: (source: string, from: string) => Promise<{ css: string; files: string[] }>
}

const ROOT = path.resolve(__dirname, '..', '..')
const GLOBALS = path.join(ROOT, 'src/styles/globals.css')
const rel = (file: string) => path.relative(ROOT, file)

describe('the public pages’ inline CSS (#3355)', () => {
  const files = publicSourceFiles().map(rel)

  it('scans what the public pages render', () => {
    expect(files).toEqual(
      expect.arrayContaining([
        'src/app/[locale]/layout.tsx',
        'src/app/[locale]/(public)/layout.tsx',
        'src/app/[locale]/(public)/automate/[client]/[platform]/page.tsx',
        'src/components/layout/public-layout-client.tsx',
        'src/components/analytics/cookie-banner.tsx',
      ])
    )
  })

  it('does not scan the signed-in app', () => {
    expect(files.filter((f) => f.startsWith('src/app/[locale]/(app)/'))).toEqual([])
  })

  let css = ''
  beforeAll(async () => {
    ;({ css } = await buildCriticalCss(fs.readFileSync(GLOBALS, 'utf8'), GLOBALS))
  }, 60_000)

  it('holds the classes an /automate page paints above the fold', () => {
    const selectors = ['.bg-paper', '.text-ink', '.min-h-screen', '.font-ibm-plex', '.text-ink-soft', '.lg\\:flex-row']
    expect(selectors.filter((selector) => !css.includes(selector))).toEqual([])
  })

  it('reads the pages under `[locale]/(public)` too, whose paths are glob syntax', () => {
    // Each of these appears only in page files under src/app/[locale]/(public)/
    // (the /automate templates, pricing, compare, docs). Given to Tailwind as
    // paths, those files matched nothing and these were missing.
    const pageOnly = ['.min-w-\\[700px\\]', '.border-separate', '.scroll-mt-20', '.lg\\:text-\\[58px\\]', '.w-\\[304px\\]']
    expect(pageOnly.filter((selector) => !css.includes(selector))).toEqual([])
  })

  it('flattens nested CSS, as the full sheet does', () => {
    // globals.css nests h1/h2 under a `:where(...)` block. Browsers without CSS
    // nesting drop a nested rule, so it must arrive flat.
    expect(css).toMatch(/:has\(\[class\^=text-\]\)\)\)\) h1[,{]/)
    expect(css).not.toMatch(/:has\(\[class\^=text-\]\)\)\)\)\{h1/)
  })

  it('is minified and small enough to inline', () => {
    // ~140 KB (~24 KB gzipped) when this was written, against 247 KB for the
    // full sheet. Every public page carries it in its HTML, so growth here is
    // growth in every page's first byte. Raise this only knowingly.
    expect(css.length).toBeLessThan(180_000)
    // Minified: no line breaks, no comment from globals.css left in.
    expect(css.split('\n').length).toBeLessThanOrEqual(2)
    expect(css.includes('Official Palette Colors')).toBe(false)
  })
})
