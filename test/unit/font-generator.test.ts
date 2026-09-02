/**
 * The font generator's alphabets.
 *
 * This tool shipped rendering Korean. Every alphabet lives in Mathematical
 * Alphanumeric Symbols, from U+1D400 up — above the BMP — and the table derived
 * each character arithmetically through `String.fromCharCode`, which takes its
 * argument modulo 65536. `fromCharCode(0x1D400)` returns U+D400, a Hangul
 * syllable. No error, valid strings, wrong alphabet, on every style.
 *
 * The arithmetic was hiding three more faults, all caught only by looking at
 * the output: `fraktur` and `sansSerif` pointed at the wrong blocks, `squared`
 * was offset onto the wrong letters, and the "letterlike holes" (ℬ, ℭ, ℌ, ℑ, …)
 * cannot be expressed as an offset at all.
 *
 * So the table is literal now, and these assertions are what a human eye
 * checking sixteen alphabets would have had to do by hand.
 */
import { applyStyle, fonts, FONT_STYLE_COUNT } from '@/components/tools/font-generator/fonts'

const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const LOWER = 'abcdefghijklmnopqrstuvwxyz'
const DIGITS = '0123456789'

/** Hangul Syllables — where the wraparound landed. */
const isHangul = (cp: number) => cp >= 0xac00 && cp <= 0xd7af
/** Lone surrogates, which is what a truncated astral code point looks like. */
const isSurrogate = (cp: number) => cp >= 0xd800 && cp <= 0xdfff

const entries = Object.entries(fonts)

describe('every styled alphabet', () => {
  it.each(entries)('%s has 26 + 26 + 10 glyphs', (_key, style) => {
    expect([...style.upper]).toHaveLength(26)
    expect([...style.lower]).toHaveLength(26)
    expect([...style.digits]).toHaveLength(10)
  })

  it.each(entries)('%s emits no Hangul and no lone surrogate', (_key, style) => {
    for (const char of [...style.upper, ...style.lower, ...style.digits]) {
      const cp = char.codePointAt(0)!
      expect(isHangul(cp)).toBe(false)
      expect(isSurrogate(cp)).toBe(false)
    }
  })

  it.each(entries)('%s maps one input character to one output character', (_key, style) => {
    for (const char of [...style.upper, ...style.lower, ...style.digits]) {
      expect([...char]).toHaveLength(1)
    }
  })
})

describe('the styles are actually different', () => {
  it('no two produce the same output', () => {
    const rendered = entries.map(([, style]) => applyStyle(style, 'Antwork'))
    // `fraktur` and `doubleStruck` were byte-identical before the rewrite,
    // and `sansSerif` duplicated the italic block.
    expect(new Set(rendered).size).toBe(rendered.length)
  })

  it('renders the alphabets it claims to', () => {
    expect(applyStyle(fonts.bold, 'A')).toBe('\u{1D400}')
    expect(applyStyle(fonts.fraktur, 'A')).toBe('\u{1D504}')
    expect(applyStyle(fonts.doubleStruck, 'A')).toBe('\u{1D538}')
    expect(applyStyle(fonts.sansSerif, 'A')).toBe('\u{1D5A0}')
    expect(applyStyle(fonts.squared, 'A')).toBe('\u{1F130}')
  })

  it('uses the letterlike holes where Unicode left gaps', () => {
    // These live outside the block because they predate it.
    expect(applyStyle(fonts.script, 'B')).toBe('ℬ')
    expect(applyStyle(fonts.fraktur, 'C')).toBe('ℭ')
    expect(applyStyle(fonts.doubleStruck, 'R')).toBe('ℝ')
    expect(applyStyle(fonts.italic, 'h')).toBe('ℎ')
  })
})

describe('applyStyle', () => {
  it('passes through anything the block does not cover', () => {
    expect(applyStyle(fonts.bold, ' ')).toBe(' ')
    expect(applyStyle(fonts.bold, '!?-')).toBe('!?-')
    expect(applyStyle(fonts.bold, '日本語')).toBe('日本語')
    expect(applyStyle(fonts.bold, '👋')).toBe('👋')
  })

  it('iterates by code point, so an emoji is not split into surrogates', () => {
    const out = applyStyle(fonts.bold, 'a👋b')
    expect(out).toBe('\u{1D41A}👋\u{1D41B}')
    expect([...out]).toHaveLength(3)
  })

  it('round-trips the full alphabet without dropping anything', () => {
    for (const [, style] of entries) {
      expect([...applyStyle(style, UPPER)]).toHaveLength(26)
      expect([...applyStyle(style, LOWER)]).toHaveLength(26)
      expect([...applyStyle(style, DIGITS)]).toHaveLength(10)
    }
  })

  it('counts the styles the page advertises', () => {
    expect(FONT_STYLE_COUNT).toBe(entries.length)
    expect(FONT_STYLE_COUNT).toBe(16)
  })
})
