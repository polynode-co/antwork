/**
 * Turbopack loader behind `import css from '@/styles/globals.css?critical'`
 * (rule in next.config.mjs): the same stylesheet, compiled with Tailwind's
 * `content` limited to the files a public page can render
 * (`public-sources.cjs`), minified, and exported as a string.
 *
 * `CriticalStyles` inlines it in the <head> of every public page, so the first
 * paint no longer waits for the full stylesheet's request; the full sheet still
 * loads at the first interaction (`FullStylesheet`). Same source, same Tailwind version,
 * same rule order, so a rule here never disagrees with the full sheet that
 * lands on top of it (#3355).
 *
 * The loader's `scope` option says which pages: `public` (every public page,
 * `?critical`) or `automate` (the /automate pages alone, `?critical-automate`).
 * See `SCOPES` in `public-sources.cjs`.
 *
 * Built on every `next build` and `next dev` from the current source, never
 * committed, so it cannot go stale.
 */
const fs = require('fs')
const path = require('path')
const postcss = require('postcss')
const tailwindcss = require('tailwindcss')
const tailwindNesting = require('tailwindcss/nesting')
const loadConfig = require('tailwindcss/loadConfig')
const autoprefixer = require('autoprefixer')
// What `tailwindcss --minify` uses: a local cssnano, or the one Tailwind ships.
const { loadCssNano } = require('tailwindcss/lib/cli/build/deps')
const { publicSourceFiles, contentGlobs, REPO_ROOT } = require('./public-sources.cjs')

/** The scope's pages' CSS for `source` (globals.css), minified. */
async function buildCriticalCss(source, from, scope = 'public') {
  const config = loadConfig(path.join(REPO_ROOT, 'tailwind.config.js'))
  const files = publicSourceFiles(scope)
  // The sources themselves, not their paths: Tailwind reads `content` paths as
  // globs, and `src/app/[locale]/(public)/…` is glob syntax, so passed as paths
  // the pages under it would match nothing and their classes would be missing.
  const content = [
    ...files.map((file) => ({ raw: fs.readFileSync(file, 'utf8'), extension: path.extname(file).slice(1) })),
    ...contentGlobs(scope).map((g) => path.join(REPO_ROOT, g)),
  ]
  // `tailwindcss/nesting` flattens globals.css's nested blocks, as Turbopack does
  // for the full sheet; left nested, browsers without CSS nesting drop them.
  const result = await postcss([
    tailwindNesting(),
    tailwindcss({ ...config, content }),
    autoprefixer(),
    loadCssNano(),
  ]).process(source, { from })
  return { css: result.css, files }
}

module.exports = function criticalCssLoader(source) {
  const callback = this.async()
  const scope = (typeof this.getOptions === 'function' && this.getOptions()?.scope) || 'public'
  buildCriticalCss(source, this.resourcePath, scope).then(
    ({ css, files }) => {
      // So `next dev` rebuilds it when a public component changes, where the
      // loader API supports it.
      if (typeof this.addDependency === 'function') files.forEach((f) => this.addDependency(f))
      callback(null, `export default ${JSON.stringify(css)};\n`)
    },
    (error) => callback(error)
  )
}

module.exports.buildCriticalCss = buildCriticalCss
