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
const ENTRY_DIRS = ['src/app/[locale]/(public)']

/**
 * Not imported by anything: the blog, changelog and docs read these from disk,
 * and their markup carries classes too.
 */
const CONTENT_GLOBS = ['./content/**/*.{md,mdx}']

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

/** Absolute paths, sorted, of every source file a public page can render. */
function publicSourceFiles() {
  const entries = [
    ...ENTRY_FILES.map((f) => path.join(REPO_ROOT, f)),
    ...ENTRY_DIRS.flatMap((d) => filesUnder(path.join(REPO_ROOT, d))),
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

module.exports = { publicSourceFiles, CONTENT_GLOBS, REPO_ROOT }
