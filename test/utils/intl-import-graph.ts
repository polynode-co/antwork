/**
 * Static import-graph walk that answers: "which top-level message namespaces
 * can client code reachable from these files read?"
 *
 * Used by `test/unit/intl-scoped-messages.test.ts` to prove every route's
 * `NextIntlClientProvider` carries the namespaces its client components use.
 *
 * Semantics, chosen to be safe rather than clever:
 * - A file is CLIENT once reached through a `'use client'` file (or is one).
 *   Everything a client file imports runs in the browser too, directive or not.
 * - A file reached only through server files is SERVER: its `useTranslations`
 *   runs against the request config, which always loads the full catalog.
 * - Edges are every static `import`/`export ... from`, side-effect `import '…'`,
 *   dynamic `import('…')` (covers `next/dynamic` and `React.lazy`) and
 *   `require('…')`. `import type` is skipped, it erases at compile time.
 *   `'use server'` modules are not followed from client files: the client only
 *   gets an RPC stub.
 * - Only `@/…` and relative specifiers are resolved; packages are leaves.
 */
import fs from 'fs'
import path from 'path'

export const REPO_ROOT = path.resolve(__dirname, '..', '..')
const SRC = path.join(REPO_ROOT, 'src')
const EXTS = ['.tsx', '.ts', '.jsx', '.js']

export interface FileInfo {
  isClient: boolean
  isServerActions: boolean
  imports: string[]
  /** Namespace paths from `useTranslations('ns.sub…')`, as written. */
  namespaces: string[]
  /** `useTranslations()` with no namespace, or `useMessages()`. */
  readsRoot: boolean
  /** `useTranslations(<expr>)` whose top-level namespace can't be read statically. */
  unresolvable: string[]
}

const cache = new Map<string, FileInfo>()

function stripComments(src: string): string {
  // Good enough for import/hook scanning: drop block and line comments while
  // leaving string contents alone in the common case (`//` inside a URL string
  // is preceded by `:`, which we keep out of the line-comment pattern).
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1')
}

function directive(src: string, name: string): boolean {
  const head = stripComments(src).trimStart()
  return head.startsWith(`'${name}'`) || head.startsWith(`"${name}"`)
}

export function resolveImport(fromFile: string, spec: string): string | null {
  let base: string
  if (spec.startsWith('@/')) base = path.join(SRC, spec.slice(2))
  else if (spec.startsWith('.')) base = path.resolve(path.dirname(fromFile), spec)
  else return null
  const candidates = [
    base,
    ...EXTS.map((e) => base + e),
    ...EXTS.map((e) => path.join(base, 'index' + e)),
  ]
  for (const c of candidates) {
    if (EXTS.includes(path.extname(c)) && fs.existsSync(c) && fs.statSync(c).isFile()) return c
  }
  return null
}

export function analyzeFile(file: string): FileInfo {
  const hit = cache.get(file)
  if (hit) return hit
  const raw = fs.readFileSync(file, 'utf8')
  const src = stripComments(raw)

  const specs = new Set<string>()
  const patterns = [
    /(?:^|[\s;])import\s+(?!type\b)[^'"`;]*?\sfrom\s*['"]([^'"]+)['"]/g,
    /(?:^|[\s;])export\s+(?!type\b)[^'"`;]*?\sfrom\s*['"]([^'"]+)['"]/g,
    /(?:^|[\s;])import\s*['"]([^'"]+)['"]/g,
    /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\brequire\(\s*['"]([^'"]+)['"]\s*\)/g,
  ]
  for (const re of patterns) for (const m of src.matchAll(re)) specs.add(m[1])
  const imports: string[] = []
  for (const s of specs) {
    const r = resolveImport(file, s)
    if (r) imports.push(r)
  }

  const namespaces = new Set<string>()
  const unresolvable: string[] = []
  let readsRoot = /\buseMessages\s*\(/.test(src)
  for (const m of src.matchAll(/\buseTranslations\s*\(\s*([^)]*?)\s*\)/g)) {
    const arg = m[1]
    if (arg === '') {
      readsRoot = true
      continue
    }
    const lit = /^(['"])([^'"]*)\1$/.exec(arg)
    const tpl = /^`([^`]*)`$/.exec(arg)
    let nsPath: string | null = null
    if (lit) nsPath = lit[2]
    else if (tpl && !tpl[1].includes('${')) nsPath = tpl[1]
    else if (tpl) {
      // `ns.sub.${x}` reads somewhere under `ns.sub`. `${x}.foo` and `ns${x}`
      // have no static namespace at all and are reported as unresolvable.
      const prefix = tpl[1].split('${')[0]
      nsPath = prefix.includes('.') ? prefix.slice(0, prefix.lastIndexOf('.')) : null
    }
    if (!nsPath || !/^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)*$/.test(nsPath)) {
      unresolvable.push(arg)
      continue
    }
    namespaces.add(nsPath)
  }

  const info: FileInfo = {
    isClient: directive(raw, 'use client'),
    isServerActions: directive(raw, 'use server'),
    imports,
    namespaces: [...namespaces],
    readsRoot,
    unresolvable,
  }
  cache.set(file, info)
  return info
}

export interface ScopeUsage {
  /** namespace -> client files that read it */
  namespaces: Map<string, Set<string>>
  /** client files calling `useTranslations()` / `useMessages()` */
  rootReaders: Set<string>
  unresolvable: Array<{ file: string; arg: string }>
  clientFiles: Set<string>
}

/** Walk from `entries` (server context) and collect client-side namespace reads. */
export function collectClientUsage(entries: string[]): ScopeUsage {
  const usage: ScopeUsage = {
    namespaces: new Map(),
    rootReaders: new Set(),
    unresolvable: [],
    clientFiles: new Set(),
  }
  const seen = new Set<string>()
  const queue: Array<[string, boolean]> = entries.map((e) => [e, false])
  while (queue.length) {
    const [file, inClient] = queue.shift()!
    const info = analyzeFile(file)
    const client = inClient || info.isClient
    const key = `${client ? 'c' : 's'}:${file}`
    if (seen.has(key)) continue
    seen.add(key)
    if (client) {
      usage.clientFiles.add(file)
      for (const ns of info.namespaces) {
        if (!usage.namespaces.has(ns)) usage.namespaces.set(ns, new Set())
        usage.namespaces.get(ns)!.add(file)
      }
      if (info.readsRoot) usage.rootReaders.add(file)
      for (const arg of info.unresolvable) usage.unresolvable.push({ file, arg })
    }
    for (const dep of info.imports) {
      const depInfo = analyzeFile(dep)
      if (client && depInfo.isServerActions) continue
      queue.push([dep, client])
    }
  }
  return usage
}

export function rel(file: string): string {
  return path.relative(REPO_ROOT, file)
}
