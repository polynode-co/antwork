/**
 * The source files a public page can render: every file reachable by import
 * from the `(public)` route group, the locale layout around it and the 404.
 *
 * `loader.cjs` gives exactly these to Tailwind as its `content`, so the CSS it
 * builds holds every class the public pages use and nothing only the signed-in
 * app uses. That is what lets the public pages inline it and paint before the
 * full stylesheet arrives (#3355).
 *
 * Edges are static `import` / `export ... from`, side-effect imports, dynamic
 * `import('…')` and `require('…')` (a component loaded on demand still renders
 * on the page); `import type` is skipped. Only `@/…` and relative specifiers
 * are followed: packages ship no Tailwind classes we compile.
 */
const fs = require('fs')
const path = require('path')

const REPO_ROOT = path.resolve(__dirname, '..', '..')
const SRC = path.join(REPO_ROOT, 'src')
const EXTS = ['.tsx', '.ts', '.jsx', '.js']

// The 404 is styled the same way (components/layout/not-found-page.tsx).
const ENTRY_FILES = ['src/app/[locale]/layout.tsx', 'src/app/not-found.tsx']
const PUBLIC_DIR = 'src/app/[locale]/(public)'

/**
 * Not imported by anything: the blog, changelog and docs read these from disk,
 * and their markup carries classes too.
 */
const CONTENT_GLOBS = ['./content/**/*.{md,mdx}']

/**
 * The `(public)` group's own files that wrap every page in it (layout, error
 * boundary), as opposed to its pages.
 */
function publicShellFiles() {
  return fs
    .readdirSync(path.join(REPO_ROOT, PUBLIC_DIR), { withFileTypes: true })
    .filter((e) => e.isFile() && EXTS.includes(path.extname(e.name)) && !/^page\./.test(e.name))
    .map((e) => `${PUBLIC_DIR}/${e.name}`)
}

/**
 * Which pages an inline sheet is for. `public`: every public page, the 404
 * and the Markdown content. `automate`: the /automate pages alone, with the
 * shell around them and the 404 (an unknown /automate URL renders it), and no
 * Markdown. Their sheet is about half the size of the `public` one, so their
 * first paint waits for half the bytes (`criticalCssScope`,
 * src/lib/critical-css-scope.ts, picks one per URL).
 */
const SCOPES = {
  public: { files: () => ENTRY_FILES, dirs: [PUBLIC_DIR], contentGlobs: CONTENT_GLOBS },
  automate: { files: () => [...ENTRY_FILES, ...publicShellFiles()], dirs: [`${PUBLIC_DIR}/automate`], contentGlobs: [] },
}

function scopeOf(name) {
  const scope = SCOPES[name]
  if (!scope) throw new Error(`Unknown critical CSS scope: ${name}`)
  return scope
}

const IMPORT_PATTERNS = [
  /(?:^|[\s;])import\s+(?!type\b)[^'"`;]*?\sfrom\s*['"]([^'"]+)['"]/g,
  /(?:^|[\s;])export\s+(?!type\b)[^'"`;]*?\sfrom\s*['"]([^'"]+)['"]/g,
  /(?:^|[\s;])import\s*['"]([^'"]+)['"]/g,
  /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g,
  /\brequire\(\s*['"]([^'"]+)['"]\s*\)/g,
]

function resolveImport(fromFile, spec) {
  let base
  if (spec.startsWith('@/')) base = path.join(SRC, spec.slice(2))
  else if (spec.startsWith('.')) base = path.resolve(path.dirname(fromFile), spec)
  else return null
  const candidates = [base, ...EXTS.map((e) => base + e), ...EXTS.map((e) => path.join(base, 'index' + e))]
  for (const c of candidates) {
    if (EXTS.includes(path.extname(c)) && fs.existsSync(c) && fs.statSync(c).isFile()) return c
  }
  return null
}

function specifiers(file) {
  const src = fs
    .readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1')
  return IMPORT_PATTERNS.flatMap((re) => [...src.matchAll(re)].map((m) => m[1]))
}

function filesUnder(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return filesUnder(full)
    return EXTS.includes(path.extname(entry.name)) ? [full] : []
  })
}

/** Absolute paths, sorted, of every source file the scope's pages can render. */
function publicSourceFiles(scopeName = 'public') {
  const scope = scopeOf(scopeName)
  const entries = [
    ...scope.files().map((f) => path.join(REPO_ROOT, f)),
    ...scope.dirs.flatMap((d) => filesUnder(path.join(REPO_ROOT, d))),
  ]
  const seen = new Set(entries)
  const queue = [...entries]
  while (queue.length) {
    const file = queue.pop()
    for (const spec of specifiers(file)) {
      const resolved = resolveImport(file, spec)
      if (resolved && !seen.has(resolved)) {
        seen.add(resolved)
        queue.push(resolved)
      }
    }
  }
  return [...seen].sort()
}

/** The Markdown globs the scope's pages render, beside its source files. */
function contentGlobs(scopeName = 'public') {
  return scopeOf(scopeName).contentGlobs
}

module.exports = { publicSourceFiles, contentGlobs, REPO_ROOT }
