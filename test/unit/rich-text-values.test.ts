import { readFileSync, readdirSync } from 'fs'
import { join, relative } from 'path'
import en from '@/messages/en.json'
import es from '@/messages/es.json'

/**
 * A `t.rich` function value only works against a TAG, never a placeholder.
 *
 * THE BUG: `aiNative.installPanel.footerHelp` read "paste {url} as an HTTP MCP
 * server" — an ICU placeholder — while the component passed
 * `url: () => <code>…</code>`. next-intl treats a function as a tag handler for
 * `<url>…</url>` only; against a placeholder it substitutes the value verbatim,
 * so the wrapper function landed in the output and React refused it:
 *
 *   Functions are not valid as a React child … <p>{transformed}</p>
 *
 * `transformed` is next-intl's own name for that wrapper, in
 * `prepareTranslationValues` — which is what identified it.
 *
 * INVISIBLE TO THE TYPE-CHECKER, because `{url}` and `<url></url>` are the same
 * type from the message side: both are just `string`. Only the message text
 * distinguishes them, so only a test over the message text can catch it. It
 * logged on every render of the connections page.
 */
const LOCALES = { en, es } as Record<string, unknown>

function messageAt(locale: string, path: string): string | undefined {
  let node: unknown = LOCALES[locale]
  for (const part of path.split('.')) {
    if (typeof node !== 'object' || node === null) return undefined
    node = (node as Record<string, unknown>)[part]
  }
  return typeof node === 'string' ? node : undefined
}

/** Every `t.rich('key', { … })` call whose values include a function. */
function richCallsWithFunctions(source: string) {
  const calls: Array<{ key: string; functionKeys: string[] }> = []
  const pattern = /\bt\.rich\(\s*'([^']+)'\s*,\s*\{/g
  let match: RegExpExecArray | null

  while ((match = pattern.exec(source))) {
    // Walk to the matching brace so nested JSX does not truncate the values.
    let depth = 1
    let i = pattern.lastIndex
    while (i < source.length && depth > 0) {
      if (source[i] === '{') depth++
      else if (source[i] === '}') depth--
      i++
    }
    const values = source.slice(pattern.lastIndex, i - 1)
    // Matches `key: (…) =>` directly. An earlier version anchored on `{` or `,`
    // before the key and therefore found NOTHING when a comment sat above it —
    // the suite then passed vacuously on the very bug it was written for.
    const functionKeys = [...values.matchAll(/(\w+)\s*:\s*\([^)]*\)\s*=>/g)].map((m) => m[1])
    if (functionKeys.length) calls.push({ key: match[1], functionKeys })
  }
  return calls
}

describe('rich-text values', () => {
  const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) return walk(full)
      return entry.name.endsWith('.tsx') ? [full] : []
    })

  const files = walk(join(process.cwd(), 'src'))
    .map((file) => [relative(process.cwd(), file), readFileSync(file, 'utf8')] as const)
    .filter(([, source]) => source.includes('t.rich('))

  const allCalls = files.flatMap(([file, source]) =>
    richCallsWithFunctions(source).map((call) => ({ file, ...call }))
  )

  it('finds the components that use rich text', () => {
    expect(files.length).toBeGreaterThan(0)
  })

  it('actually detects function values, rather than passing on an empty set', () => {
    // The per-file test returns early when a file has no function values, so
    // without this the whole suite goes green if the detection breaks. It did,
    // once, and the suite passed against the known-bad message.
    expect(allCalls.length).toBeGreaterThanOrEqual(2)
    expect(allCalls.flatMap((c) => c.functionKeys)).toContain('url')
  })

  it.each(files.map(([f, s]) => [f, s]))('%s pairs every function value with a tag', (file, source) => {
    const namespaces = [...source.matchAll(/useTranslations\('([^']+)'\)/g)].map((m) => m[1])
    const distinct = [...new Set(namespaces)]
    const calls = richCallsWithFunctions(source)
    if (!calls.length) return

    // One namespace per file keeps the key resolvable. If this ever fails,
    // split the component rather than weakening the check.
    expect(distinct).toHaveLength(1)

    for (const { key, functionKeys } of calls) {
      for (const locale of Object.keys(LOCALES)) {
        const message = messageAt(locale, `${distinct[0]}.${key}`)
        expect(message).toBeDefined()
        for (const name of functionKeys) {
          // The whole invariant, in two lines.
          expect(message).toContain(`<${name}>`)
          expect(message).not.toContain(`{${name}}`)
        }
      }
    }
  })
})
