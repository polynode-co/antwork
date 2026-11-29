/**
 * Truncating post text for a platform field must never split a character.
 *
 * A LinkedIn company-page post written in Unicode bold (like the fixture
 * below) with one image failed five times with LinkedIn answering 500. The
 * image title was the first 50 UTF-16 units of the text, which ended in a lone
 * `\ud835`.
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import { truncateChars } from '@/lib/platforms/common/truncate'

const isWellFormed = (s: string) => !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(s)

describe('truncateChars', () => {
  it('does not split the surrogate pair that broke the LinkedIn post', () => {
    const text = '𝗘𝘅𝗮𝗺𝗽𝗹𝗲 𝗦𝗵𝗼𝗽 𝗼𝗽𝗲𝗻 𝗹𝗮𝘁𝗲 𝗼𝗻 𝗙𝗿𝗶𝗱𝗮𝘆𝘀'
    expect(isWellFormed(text.substring(0, 50))).toBe(false) // the old behaviour
    const cut = truncateChars(text, 50)
    expect(isWellFormed(cut)).toBe(true)
    expect(Array.from(cut).length).toBeLessThanOrEqual(50)
  })

  it('counts characters, not code units', () => {
    expect(truncateChars('😀😀😀', 2)).toBe('😀😀')
  })

  it('returns short text unchanged', () => {
    expect(truncateChars('hello', 50)).toBe('hello')
    expect(truncateChars('', 50)).toBe('')
  })

  it('handles plain ASCII like substring did', () => {
    expect(truncateChars('abcdef', 3)).toBe('abc')
  })
})

describe('publishers truncate by character', () => {
  it.each([
    'src/lib/platforms/linkedin/publisher.ts',
    'src/lib/platforms/pinterest/publisher.ts',
    // The upload's title and description are cut here since #3611.
    'src/lib/platforms/youtube/upload-metadata.ts',
  ])('%s sends no code-unit-truncated post text', (path) => {
    const src = readFileSync(join(process.cwd(), path), 'utf8')
    expect(src).not.toMatch(/(text|Title|title|Description|tag)\)?\??\.(trim\(\)\.)?substring\(0, *\d+\)/)
    expect(src).toContain('truncateChars(')
  })
})
