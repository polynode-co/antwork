/**
 * Every message a client component can read must be in the scoped catalog its
 * route ships. See src/i18n/client-namespaces.ts.
 *
 * A miss here is not cosmetic: next-intl renders the raw key (`tools.foo.title`)
 * to the user and logs MISSING_MESSAGE. So this walks the real import graph
 * from every route file under `src/app/[locale]` and proves coverage:
 *
 *   provided(file) = root
 *                  + the scope of every ancestor `layout.tsx` (own dir included)
 *                  + the page's own `<IntlScope>` when the file is a page
 *   used(file)     = every `useTranslations('ns…')` in a file that runs on the
 *                    client (a `'use client'` file or anything it imports),
 *                    plus the declared namespaces of root-level readers
 *
 * and fails on anything used but not provided.
 */
import fs from 'fs'
import path from 'path'
import { INTL_SCOPES, ROOT_MESSAGE_READERS, type IntlScopeName } from '@/i18n/client-namespaces'
import { collectClientUsage, rel, REPO_ROOT } from '../utils/intl-import-graph'
import en from '@/messages/en.json'
import es from '@/messages/es.json'

const LOCALE_DIR = path.join(REPO_ROOT, 'src/app/[locale]')
const ROUTE_FILES = /^(page|layout|error|loading|not-found|template|default)\.(tsx|ts|jsx|js)$/

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name)
    return e.isDirectory() ? walk(p) : ROUTE_FILES.test(e.name) ? [p] : []
  })
}

/** `<IntlScope scope="x"` or `scopedLayout('x')` declared in a file. */
function declaredScopes(file: string): string[] {
  const src = fs.readFileSync(file, 'utf8')
  return [
    ...[...src.matchAll(/<IntlScope\b[^>]*?\bscope=["']([^"']+)["']/g)].map((m) => m[1]),
    ...[...src.matchAll(/\bscopedLayout\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1]),
  ]
}

function has(catalog: unknown, dotted: string): boolean {
  let v: unknown = catalog
  for (const k of dotted.split('.')) {
    if (typeof v !== 'object' || v === null) return false
    v = (v as Record<string, unknown>)[k]
  }
  return v !== undefined
}

/** `used` is covered when a provided path equals it or is an ancestor of it. */
function covered(used: string, provided: string[]): boolean {
  return provided.some((p) => used === p || used.startsWith(p + '.'))
}

const routeFiles = walk(LOCALE_DIR).sort()
const rootLayout = path.join(LOCALE_DIR, 'layout.tsx')

function providedFor(file: string): string[] {
  const scopes: string[] = ['root']
  const fileDir = path.dirname(file)
  // Ancestor layouts, own directory included. The root `[locale]/layout.tsx`
  // provides `root` itself rather than through `<IntlScope>`.
  for (let dir = fileDir; dir.startsWith(LOCALE_DIR); dir = path.dirname(dir)) {
    const layout = path.join(dir, 'layout.tsx')
    if (layout !== rootLayout && fs.existsSync(layout)) scopes.push(...declaredScopes(layout))
    if (dir === LOCALE_DIR) break
  }
  if (/^page\./.test(path.basename(file))) scopes.push(...declaredScopes(file))
  return scopes.flatMap((s) => [...(INTL_SCOPES[s as IntlScopeName] ?? [])])
}

describe('scoped client messages', () => {
  it('found the route tree', () => {
    expect(routeFiles.length).toBeGreaterThan(100)
  })

  it('every declared scope exists and only appears in layouts and pages', () => {
    for (const file of walk(LOCALE_DIR)) {
      for (const scope of declaredScopes(file)) {
        expect({ file: rel(file), scope, known: scope in INTL_SCOPES }).toEqual({ file: rel(file), scope, known: true })
        expect(path.basename(file)).toMatch(/^(layout|page)\./)
      }
    }
  })

  it('every scoped path exists in both locales', () => {
    const missing: string[] = []
    const paths = [...Object.values(INTL_SCOPES).flat(), ...Object.values(ROOT_MESSAGE_READERS).flat()]
    for (const p of paths) {
      if (!has(en, p)) missing.push(`en: ${p}`)
      if (!has(es, p)) missing.push(`es: ${p}`)
    }
    expect(missing).toEqual([])
  })

  it('the root layout provides exactly the `root` scope', () => {
    const src = fs.readFileSync(rootLayout, 'utf8')
    expect(src).toMatch(/scopeMessages\(locale,\s*'root'\)/)
    expect(src).not.toMatch(/@\/messages\//)
  })

  it.each(routeFiles.map((f) => [rel(f), f]))('%s ships every namespace its client code reads', (_name, file) => {
    const usage = collectClientUsage([file])
    const provided = providedFor(file)

    // A namespace computed at runtime can't be checked. Make it static, or
    // move the read into a root reader declared in ROOT_MESSAGE_READERS.
    expect(usage.unresolvable.map((u) => `${rel(u.file)}: useTranslations(${u.arg})`)).toEqual([])

    const undeclaredRootReaders = [...usage.rootReaders].map(rel).filter((f) => !(f in ROOT_MESSAGE_READERS))
    expect(undeclaredRootReaders).toEqual([])

    const used = new Map<string, Set<string>>()
    for (const [ns, files] of usage.namespaces) used.set(ns, new Set([...files].map(rel)))
    for (const reader of usage.rootReaders) {
      for (const ns of ROOT_MESSAGE_READERS[rel(reader)] ?? []) {
        if (!used.has(ns)) used.set(ns, new Set())
        used.get(ns)!.add(rel(reader))
      }
    }

    const missing = [...used]
      .filter(([ns]) => !covered(ns, provided))
      .map(([ns, files]) => `${ns}  (read by ${[...files].join(', ')})`)
    expect(missing).toEqual([])
  })

  it('install-instructions only resolves keys under its declared namespace', () => {
    // It calls `useTranslations()` with keys from this file, so the declaration
    // in ROOT_MESSAGE_READERS is only true while every key here lives under it.
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/lib/mcp-install.ts'), 'utf8')
    const keys = [...src.matchAll(/['"`]((?:aiNative|[a-z][A-Za-z]+)\.[A-Za-z0-9_.]+)['"`]/g)].map((m) => m[1])
    const declared = [...ROOT_MESSAGE_READERS['src/components/onboarding/install-instructions.tsx']]
    expect(keys.length).toBeGreaterThan(10)
    expect(keys.filter((k) => !covered(k, declared) && has(en, k.split('.')[0]))).toEqual([])
  })

  it('the full catalogs never reach client code', () => {
    // `intl-scope.tsx` imports both catalogs. Reaching it from a client file
    // would bundle ~900 KB of JSON as JavaScript.
    const usage = collectClientUsage(routeFiles)
    const leaks = [...usage.clientFiles].map(rel).filter((f) => f === 'src/i18n/intl-scope.tsx')
    expect(leaks).toEqual([])
  })
})
