import { readFileSync, readdirSync } from 'fs'
import { join, relative } from 'path'
import en from '@/messages/en.json'
import es from '@/messages/es.json'

/**
 * Every literal translation key a component asks for must exist.
 *
 * THE GAP THIS CLOSES: `i18n-parity` checks en and es carry the SAME keys, so a
 * key missing from BOTH passes it. The media page shipped a sort dropdown
 * reading `media.sort.label` / `.newest` / `.oldest` / `.largest` / `.name`
 * while the messages still held the previous control's `sortBy` / `dateNewest`
 * / `nameAZ`. Parity was perfect and every option rendered as an error.
 *
 * Only LITERAL keys are checked. `t(`sort.${key}`)` cannot be resolved from the
 * source, which is why the dynamic half of that same dropdown is invisible here
 * — but `t('sort.label')` sat right beside it and is exactly the kind of thing
 * this catches.
 */
const LOCALES: Record<string, unknown> = { en, es }

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) return walk(full)
    return /\.tsx?$/.test(entry.name) ? [full] : []
  })
}

function resolve(messages: unknown, path: string): unknown {
  let node = messages
  for (const part of path.split('.')) {
    if (typeof node !== 'object' || node === null) return undefined
    node = (node as Record<string, unknown>)[part]
  }
  return node
}

/**
 * Every namespace a file has in scope.
 *
 * Namespaces are collected per FILE, not per variable, and a key passes if it
 * resolves under any of them. That is deliberately loose, and the looseness is
 * what makes the check trustworthy:
 *
 *   - `t` is routinely a function PARAMETER typed
 *     `ReturnType<typeof useTranslations<'login.errors'>>`, bound to a
 *     different namespace from the `const t` elsewhere in the same file.
 *   - a file may declare `const t` twice, in two components, against two
 *     namespaces.
 *
 * Tracking variable to namespace one-to-one reported eighteen failures on this
 * codebase and seventeen were the checker's own scope-blindness. A guard that
 * cries wolf gets deleted, so it asks the weaker question it can answer
 * honestly: does this key exist ANYWHERE this file translates from? A key that
 * exists under no namespace in the file is a defect either way — which is
 * exactly the media sort dropdown.
 */
function namespacesIn(source: string): string[] {
  const found = new Set<string>()
  for (const m of source.matchAll(/useTranslations\s*\(\s*'([^']*)'/g)) found.add(m[1])
  // The type-argument form, used where a translator is passed as a parameter.
  for (const m of source.matchAll(/useTranslations<\s*'([^']*)'\s*>/g)) found.add(m[1])
  return [...found]
}

/**
 * A namespace this checker cannot know.
 *
 * `useTranslations(cond ? 'a' : 'b')` and template-literal namespaces resolve
 * at runtime. Any key checked against a partial namespace list would fail for a
 * reason that is the checker's, not the code's, so the file is skipped whole.
 */
function hasDynamicNamespace(source: string): boolean {
  return /useTranslations\s*\(\s*[^'\s)]/.test(source) || /useTranslations\s*\(\s*$/m.test(source)
}

/**
 * The variables that actually hold a translator.
 *
 * Matching any callee starting with `t` caught `toggleSuggestion('1')` and
 * `trackToolView('character-counter')` and reported them as missing keys. The
 * name has to be bound to a translator to be worth checking.
 */
function translatorNames(source: string): string[] {
  const names = new Set<string>()
  for (const m of source.matchAll(/const\s+(\w+)\s*=\s*useTranslations\s*[<(]/g)) names.add(m[1])
  // Translators passed as parameters, e.g. `t: ReturnType<typeof useTranslations<'x'>>`.
  for (const m of source.matchAll(/(\w+)\s*:\s*ReturnType<\s*typeof\s+useTranslations/g)) {
    names.add(m[1])
  }
  return [...names]
}

/** Literal keys asked for by a known translator. */
function keysIn(source: string): string[] {
  const keys: string[] = []
  for (const name of translatorNames(source)) {
    const pattern = new RegExp(`\\b${name}(?:\\.rich)?\\(\\s*'([^']+)'`, 'g')
    for (const m of source.matchAll(pattern)) keys.push(m[1])
  }
  return keys
}

const FILES = walk(join(process.cwd(), 'src'))
  .map((file) => [relative(process.cwd(), file), readFileSync(file, 'utf8')] as const)
  .filter(([, source]) => source.includes('useTranslations('))

describe('translation keys resolve', () => {
  it('finds the files that translate', () => {
    expect(FILES.length).toBeGreaterThan(20)
  })

  it('actually extracts keys, rather than passing on an empty set', () => {
    // Without this the whole suite goes green if the extraction breaks — the
    // failure mode that has bitten three times in this codebase.
    const total = FILES.reduce((n, [, source]) => n + keysIn(source).length, 0)
    expect(total).toBeGreaterThan(200)
    expect(FILES.filter(([, s]) => !hasDynamicNamespace(s)).length).toBeGreaterThan(20)
  })

  it.each(Object.keys(LOCALES))('every literal key exists in %s', (locale) => {
    const missing: string[] = []

    for (const [file, source] of FILES) {
      if (hasDynamicNamespace(source)) continue
      const namespaces = namespacesIn(source)
      if (!namespaces.length) continue

      for (const key of keysIn(source)) {
        const found = namespaces.some(
          (ns) => resolve(LOCALES[locale], ns ? `${ns}.${key}` : key) !== undefined
        )
        if (!found) missing.push(`${file} -> ${key}`)
      }
    }

    expect(missing).toEqual([])
  })
})
