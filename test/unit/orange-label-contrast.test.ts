import { readdirSync, readFileSync, statSync } from 'fs'
import { join, relative } from 'path'
import { surfaceColors } from '@/lib/colors'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { flatButtonClass } from '@/components/ui/flat-button'

/**
 * No light label on the brand orange (#3450).
 *
 * White on flame (#FF6D1F) is about 2.8:1, which fails WCAG AA for text of any
 * size (4.5:1 normal, 3:1 large). Ink on flame is about 6.2:1. So every orange
 * fill that carries text or an icon uses an ink label: the shared buttons, and
 * every one-off badge, pill, tab and checkbox written by hand.
 *
 * The scan reads every `className` / `cn()` / `clsx()` expression and every
 * string literal under `src/`, and fails when one paints an orange background
 * and a light text colour for the same state (`hover:`, `md:`, `data-[…]:`…),
 * so `bg-flame md:bg-transparent md:text-white` passes and
 * `hover:bg-flame hover:text-white` does not.
 *
 * It cannot see a light icon inside an orange parent written in another
 * element, nor inline styles; those were fixed by hand in the same PR, and the
 * emails' primary button is ink, not orange (`emailButton`).
 */

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** The orange fills in use: flame, and the two hover shades written inline. */
const ORANGES = [surfaceColors.flame, '#FF8A4C', '#E85F14']

const ORANGE_BG = /^bg-(flame|\[#ff6d1f\]|\[#ff8a4c\]|\[#e85f14\]|palette-(gold|orange|blue)|orange-[4-6]00)(\/(\d+))?$/i
const LIGHT_TEXT = /^text-(white|paper|cream|palette-cream|\[#(fff|ffffff|fdfcf9|faf3e1)\])(\/\d+)?$/i
const ANY_BG = /^bg-/
const ANY_TEXT_COLOUR = /^text-(?!(xs|sm|base|lg|xl|\d?xl|left|right|center|justify|start|end|wrap|nowrap|balance|pretty|ellipsis|clip)$)(?!\[\d)/

/** Split `md:hover:!bg-flame/90` into its state prefix and utility. */
function splitToken(token: string): { prefix: string; utility: string } {
  let depth = 0
  let cut = -1
  for (let i = 0; i < token.length; i++) {
    const c = token[i]
    if (c === '[') depth++
    else if (c === ']') depth--
    else if (c === ':' && depth === 0) cut = i
  }
  const prefix = cut === -1 ? '' : token.slice(0, cut + 1).replace(/!/g, '')
  const utility = token.slice(cut + 1).replace(/^!/, '').replace(/!$/, '')
  return { prefix, utility }
}

function isOrangeBg(utility: string): boolean {
  const m = ORANGE_BG.exec(utility)
  if (!m) return false
  // `bg-flame/10` is a tint, not a fill.
  return m[4] === undefined || Number(m[4]) >= 50
}

/** The state prefixes in which this class list puts a light label on orange. */
function lightOnOrangeStates(classes: string): string[] {
  const bg = new Map<string, 'orange' | 'other'>()
  const text = new Map<string, 'light' | 'other'>()
  for (const token of classes.split(/\s+/).filter(Boolean)) {
    const { prefix, utility } = splitToken(token)
    if (ANY_BG.test(utility)) bg.set(prefix, isOrangeBg(utility) ? 'orange' : 'other')
    else if (LIGHT_TEXT.test(utility)) text.set(prefix, 'light')
    else if (ANY_TEXT_COLOUR.test(utility)) text.set(prefix, 'other')
  }
  const states = new Set([...bg.keys(), ...text.keys()])
  return [...states].filter((p) => (bg.get(p) ?? bg.get('')) === 'orange' && (text.get(p) ?? text.get('')) === 'light')
}

/** Every string literal in `src` (template literals by their static text), with its offset. */
function stringLiterals(src: string): { start: number; end: number; text: string }[] {
  const out: { start: number; end: number; text: string }[] = []
  let i = 0
  while (i < src.length) {
    const c = src[i]
    if (c === '/' && src[i + 1] === '/') { i = src.indexOf('\n', i); if (i === -1) break; continue }
    if (c === '/' && src[i + 1] === '*') { i = src.indexOf('*/', i + 2); if (i === -1) break; i += 2; continue }
    if (c === '"' || c === "'" || c === '`') {
      const start = i
      let text = ''
      let depth = 0
      i++
      while (i < src.length) {
        const d = src[i]
        if (d === '\\') { i += 2; continue }
        if (c === '`' && d === '$' && src[i + 1] === '{') { depth++; text += ' '; i += 2; continue }
        if (c === '`' && depth > 0 && d === '}') { depth--; i++; continue }
        if (depth === 0 && d === c) break
        if (depth === 0) text += d
        i++
      }
      out.push({ start, end: i, text })
    }
    i++
  }
  return out
}

type Literal = ReturnType<typeof stringLiterals>[number]

/**
 * The class lists one expression can produce: its unconditional literals plus
 * one arm of each `cond ? 'a' : 'b'`, so the two arms of a ternary are never
 * read as one list (`x ? 'bg-flame text-ink' : 'hover:text-white'` passes).
 * A `?` arm without a literal `:` arm is optional.
 */
function classLists(src: string, lits: Literal[]): string[] {
  const base: string[] = []
  const groups: string[][] = []
  let pending: { group: string[]; end: number } | null = null
  for (const lit of lits) {
    const before = src.slice(0, lit.start).trimEnd().slice(-1)
    if (pending && /^\s*:\s*$/.test(src.slice(pending.end + 1, lit.start))) {
      pending.group[1] = lit.text
      pending = null
    } else if (before === '?') {
      const group = [lit.text, '']
      groups.push(group)
      pending = { group, end: lit.end }
    } else {
      base.push(lit.text)
      pending = null
    }
  }
  let lists = [base.join(' ')]
  for (const group of groups) {
    lists = lists.flatMap((l) => group.map((arm) => `${l} ${arm}`))
    if (lists.length > 512) break
  }
  return lists
}

/** The class lists of every `className=…`, `cn(…)` and `clsx(…)` expression. */
function classExpressions(src: string, literals: Literal[]): { at: number; text: string }[] {
  const out: { at: number; text: string }[] = []
  const byStart = new Map(literals.map((l) => [l.start, l]))
  const opener = /\b(className=|classNames?=|cn\(|clsx\()/g
  let m: RegExpExecArray | null
  while ((m = opener.exec(src))) {
    const from = m.index + m[0].length
    const open = m[0].endsWith('(') ? '(' : src[from]
    if (open !== '{' && open !== '(') continue
    const close = open === '{' ? '}' : ')'
    let depth = 0
    let end = from - (open === '(' ? 1 : 0)
    for (let j = end; j < src.length; j++) {
      const lit = byStart.get(j)
      if (lit) { j = lit.end; continue }
      if (src[j] === open) depth++
      else if (src[j] === close && --depth === 0) { end = j; break }
    }
    const inside = literals.filter((l) => l.start > m!.index && l.end <= end)
    for (const text of classLists(src, inside)) out.push({ at: m.index, text })
  }
  return out
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sourceFiles(path)
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : []
  })
}

const ROOT = join(__dirname, '..', '..')

describe('labels on the brand orange', () => {
  it('ink clears AA on every orange fill; white does not', () => {
    for (const orange of ORANGES) {
      expect(contrast(surfaceColors.ink, orange)).toBeGreaterThanOrEqual(4.5)
      expect(contrast('#FFFFFF', orange)).toBeLessThan(4.5)
    }
  })

  it('the shared primary buttons use the ink label', () => {
    for (const cls of [raisedButtonClass('primary'), raisedButtonClass('primary', 'lg'), flatButtonClass('primary')]) {
      expect(cls).toContain('text-ink')
      expect(lightOnOrangeStates(cls)).toEqual([])
    }
  })

  it('the state check reads prefixes', () => {
    expect(lightOnOrangeStates('bg-flame text-white')).toEqual([''])
    expect(lightOnOrangeStates('bg-flame text-ink')).toEqual([])
    expect(lightOnOrangeStates('hover:bg-flame hover:text-white')).toEqual(['hover:'])
    expect(lightOnOrangeStates('text-white hover:bg-flame')).toEqual(['hover:'])
    expect(lightOnOrangeStates('bg-flame text-ink md:bg-transparent md:text-white')).toEqual([])
    expect(lightOnOrangeStates('!bg-flame !text-white')).toEqual([''])
    expect(lightOnOrangeStates('bg-flame/10 text-white')).toEqual([])
    expect(lightOnOrangeStates('bg-ink text-white')).toEqual([])
  })

  it('reads ternary arms apart, and each arm with the unconditional classes', () => {
    const flagged = (src: string) => {
      const lits = stringLiterals(src)
      return classLists(src, lits).some((l) => lightOnOrangeStates(l).length > 0)
    }
    expect(flagged(`cn('px-2', on ? 'bg-flame text-ink' : 'hover:text-white')`)).toBe(false)
    expect(flagged(`cn('px-2 text-white', on ? 'bg-flame' : 'bg-ink')`)).toBe(true)
    expect(flagged(`cn('px-2', on && 'bg-flame', 'text-white')`)).toBe(true)
  })

  it('no class list under src/ puts a light label on orange', () => {
    const offenders: string[] = []
    for (const file of sourceFiles(join(ROOT, 'src'))) {
      const src = readFileSync(file, 'utf8')
      if (!/bg-(flame|\[#ff6d1f\]|\[#ff8a4c\]|\[#e85f14\]|palette-|orange-)/i.test(src)) continue
      const literals = stringLiterals(src)
      const chunks = [
        ...classExpressions(src, literals),
        ...literals.map((l) => ({ at: l.start, text: l.text })),
      ]
      for (const { at, text } of chunks) {
        const states = lightOnOrangeStates(text)
        if (!states.length) continue
        const line = src.slice(0, at).split('\n').length
        offenders.push(`${relative(ROOT, file)}:${line} [${states.map((s) => s || 'base').join(', ')}]`)
      }
    }
    expect([...new Set(offenders)]).toEqual([])
  })
})
