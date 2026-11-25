/**
 * What every page downloads before its first paint, held to what #3332 left.
 *
 * An /automate page whose hero is plain server-rendered text still painted
 * late on mobile. Nothing was wrong with the hero; the shared layouts made
 * every page fetch things it did not need:
 *
 * - four preloaded fonts (160 KB at high priority, competing with the
 *   stylesheet the first paint waits for), two of which only the landing page
 *   draws above the fold;
 * - the Firestore and Storage SDKs (~170 KB gzipped, a quarter of the page's
 *   JavaScript), because the auth providers imported `@/lib/firebase`
 *   statically.
 *
 * Both are one careless import away from coming back, and neither shows up in
 * type-check, lint or a passing build. So this walks the STATIC import graph
 * from the layouts every route renders inside (a dynamic `import()` is a
 * separate chunk fetched on use, which is the point) and fails when it reaches
 * either again.
 */
import fs from 'fs'
import path from 'path'
import { REPO_ROOT, rel, resolveImport } from '../utils/intl-import-graph'

const SHARED_LAYOUTS = [
  'src/app/[locale]/layout.tsx',
  'src/app/[locale]/(public)/layout.tsx',
].map((f) => path.join(REPO_ROOT, f))

const STATIC_IMPORTS = [
  /(?:^|[\s;])import\s+(?!type\b)[^'"`;]*?\sfrom\s*['"]([^'"]+)['"]/g,
  /(?:^|[\s;])export\s+(?!type\b)[^'"`;]*?\sfrom\s*['"]([^'"]+)['"]/g,
  /(?:^|[\s;])import\s*['"]([^'"]+)['"]/g,
]

function staticSpecifiers(file: string): string[] {
  const src = fs
    .readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1')
  return STATIC_IMPORTS.flatMap((re) => [...src.matchAll(re)].map((m) => m[1]))
}

/** Every file reachable through static imports, with the file that pulled it in. */
function staticGraph(entries: string[]): Map<string, string | null> {
  const seen = new Map<string, string | null>(entries.map((e) => [e, null]))
  const queue = [...entries]
  while (queue.length) {
    const file = queue.pop() as string
    for (const spec of staticSpecifiers(file)) {
      const resolved = resolveImport(file, spec)
      if (resolved && !seen.has(resolved)) {
        seen.set(resolved, file)
        queue.push(resolved)
      }
    }
  }
  return seen
}

function chain(graph: Map<string, string | null>, file: string): string {
  const out = [rel(file)]
  for (let from = graph.get(file); from; from = graph.get(from)) out.unshift(rel(from))
  return out.join(' -> ')
}

describe('what every page loads before its first paint (#3332)', () => {
  const graph = staticGraph(SHARED_LAYOUTS)

  it('walks a real graph', () => {
    // If the layouts move, this test must move with them, not pass on nothing.
    expect(graph.has(path.join(REPO_ROOT, 'src/components/auth/auth-context.tsx'))).toBe(true)
    expect(graph.has(path.join(REPO_ROOT, 'src/lib/fonts.ts'))).toBe(true)
  })

  it('keeps the Firestore and Storage SDKs out of the shared layouts', () => {
    const heavy = /^firebase\/(firestore|storage)(\/|$)/
    const offenders = [...graph.keys()]
      .filter((file) => staticSpecifiers(file).some((spec) => heavy.test(spec)))
      .map((file) => chain(graph, file))
    // Reach Firestore from a shared provider with a dynamic import inside the
    // function that needs it; see src/lib/profile-store.ts.
    expect(offenders).toEqual([])
  })

  it('reaches Firestore from the auth provider through one module that binds db itself (#3370)', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/components/auth/auth-context.tsx'), 'utf8')
    const dynamic = [...src.matchAll(/import\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1])
    // Loading `firebase/firestore` and `@/lib/firebase` separately and merging
    // them is what handed `doc()` a broken `db` in prd.
    expect(dynamic.filter((spec) => /^(firebase\/firestore|@\/lib\/firebase)$/.test(spec))).toEqual([])
    expect(dynamic).toContain('@/lib/profile-store')
  })

  it('preloads the landing-only fonts on the landing page alone', () => {
    const landingFonts = path.join(REPO_ROOT, 'src/lib/fonts-landing.ts')
    expect(graph.has(landingFonts) ? chain(graph, landingFonts) : null).toBeNull()
  })

  it('preloads only IBM Plex and JetBrains Mono from the shared font module', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/lib/fonts.ts'), 'utf8')
    const preloaded = [...src.matchAll(/export const (\w+) = localFont\(\{[^}]*?preload:\s*true/g)].map((m) => m[1])
    // A third preload is ~40 KB more competing with the stylesheet on every
    // page. Add one only for a face most routes set above the fold.
    expect(preloaded.sort()).toEqual(['ibmPlexSans', 'jetbrainsMono'])
  })
})
