/**
 * The CSS public pages inline in their <head> (#3355): `globals.css` compiled
 * with Tailwind scanning only what a public page can render
 * (scripts/critical-css/). It replaced a render-blocking stylesheet request, so
 * it must hold what the pages draw, and stay small enough to be worth inlining.
 */
import fs from 'fs'
import path from 'path'
import zlib from 'zlib'

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { publicSourceFiles } = require('../../scripts/critical-css/public-sources.cjs') as {
  publicSourceFiles: (scope?: 'public' | 'automate') => string[]
}
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { buildCriticalCss } = require('../../scripts/critical-css/loader.cjs') as {
  buildCriticalCss: (source: string, from: string, scope?: 'public' | 'automate') => Promise<{ css: string; files: string[] }>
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
    const pageOnly = ['.min-w-\\[700px\\]', '.border-separate', '.scroll-mt-20', '.lg\\:text-\\[58px\\]', '.w-\\[264px\\]']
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

/**
 * The /automate pages' own inline sheet (`?critical-automate`): compiled from
 * their source alone, so the bytes before their hero are about half the
 * `public` sheet's. Their desktop LCP is the hero's text, which paints once the
 * <head> and the header have arrived: every KB here is on that path.
 */
describe('the /automate pages’ inline CSS', () => {
  const files = publicSourceFiles('automate').map(rel)

  it('scans the /automate routes, the shell around them and the 404', () => {
    expect(files).toEqual(
      expect.arrayContaining([
        'src/app/[locale]/layout.tsx',
        'src/app/[locale]/(public)/layout.tsx',
        'src/app/[locale]/(public)/error.tsx',
        'src/app/not-found.tsx',
        'src/app/[locale]/(public)/automate/page.tsx',
        'src/app/[locale]/(public)/automate/[client]/page.tsx',
        'src/app/[locale]/(public)/automate/[client]/[platform]/page.tsx',
        'src/components/landing/ai-native/landing-header.tsx',
        'src/components/landing/ai-native/landing-footer.tsx',
        'src/components/layout/public-layout-client.tsx',
      ])
    )
  })

  it('does not scan the other public pages or the signed-in app', () => {
    expect(files).not.toContain('src/app/[locale]/(public)/page.tsx')
    expect(files.filter((f) => /^src\/app\/\[locale\]\/\(public\)\/(?!automate\/)[^/]+\//.test(f))).toEqual([])
    expect(files.filter((f) => f.startsWith('src/app/[locale]/(app)/'))).toEqual([])
  })

  it('is a subset of the public pages’ scan, so the `public` sheet covers these pages too', () => {
    const all = new Set(publicSourceFiles().map(rel))
    expect(files.filter((f) => !all.has(f))).toEqual([])
  })

  let css = ''
  let publicCss = ''
  beforeAll(async () => {
    const source = fs.readFileSync(GLOBALS, 'utf8')
    ;[{ css }, { css: publicCss }] = await Promise.all([
      buildCriticalCss(source, GLOBALS, 'automate'),
      buildCriticalCss(source, GLOBALS),
    ])
  }, 120_000)

  it('holds the classes an /automate page paints above the fold', () => {
    const selectors = ['.bg-paper', '.text-ink', '.min-h-screen', '.font-ibm-plex', '.text-ink-soft', '.md\\:text-\\[76px\\]', '.max-w-\\[760px\\]']
    expect(selectors.filter((selector) => !css.includes(selector))).toEqual([])
  })

  it('stays within its budget, well under the public pages’ sheet', () => {
    // ~71 KB (~14 KB gzipped) when this was written, against ~160 KB (~28 KB
    // gzipped) for the `public` sheet. Each /automate page carries it before
    // its hero, so growth here is growth in what its first paint waits for.
    // Raise this only knowingly.
    const gzipped = zlib.gzipSync(css).length
    expect(gzipped).toBeLessThan(18_000)
    expect(gzipped).toBeLessThan(zlib.gzipSync(publicCss).length * 0.7)
  })
})
