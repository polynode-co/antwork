/**
 * Mastodon's 500 is graphemes with every scheme-qualified link at 23 and a
 * remote mention counted without its server (`StatusLengthValidator`).
 */
import { hasWeightedCount, weightedLength } from '@/lib/platforms/common/weighted-count'
import { plainTextHardCap, validateTextForPlatform } from '@/lib/platforms/common/text-validations'

describe('Mastodon character count', () => {
  it('counts graphemes, so an emoji is one', () => {
    expect(weightedLength('mastodon', 'Shipped 🚀')).toBe(9)
    expect(weightedLength('mastodon', '👨‍👩‍👧‍👦')).toBe(1)
  })

  it('bills every http(s) link at 23, whatever its length', () => {
    const long = `https://example.com/${'a'.repeat(200)}`
    expect(weightedLength('mastodon', long)).toBe(23)
    expect(weightedLength('mastodon', 'go https://a.io')).toBe(3 + 23)
    expect(weightedLength('mastodon', 'https://a.io and https://b.io')).toBe(23 + 5 + 23)
  })

  it('keeps trailing punctuation outside the link, in linear time', () => {
    expect(weightedLength('mastodon', 'see https://a.io/x).')).toBe(4 + 23 + 2)
    // A long run of punctuation inside a link: the old `[…]+$` regex retried it
    // from every position.
    const bangs = `https://a.io/${'!'.repeat(20000)}x`
    const started = Date.now()
    expect(weightedLength('mastodon', bangs)).toBe(23)
    expect(Date.now() - started).toBeLessThan(1000)
  })

  it('counts a bare domain letter by letter, as Mastodon does', () => {
    expect(weightedLength('mastodon', 'antwork.io')).toBe(10)
  })

  it('counts trailing punctuation outside the link', () => {
    expect(weightedLength('mastodon', 'see https://a.io.')).toBe(4 + 23 + 1)
  })

  it('counts a remote mention as @name only', () => {
    expect(weightedLength('mastodon', '@someone@mastodon.social hi')).toBe('@someone hi'.length)
    expect(weightedLength('mastodon', '@iker hi')).toBe(8)
  })

  it('is a weighted count, so the composer does not cap it by .length', () => {
    expect(hasWeightedCount('mastodon')).toBe(true)
    expect(plainTextHardCap(['mastodon'], 1000)).toBeUndefined()
  })

  it('accepts a post a .length count would refuse', () => {
    const text = `${'a'.repeat(470)} https://example.com/${'x'.repeat(100)}`
    expect(text.length).toBeGreaterThan(500)
    expect(validateTextForPlatform('mastodon', text).valid).toBe(true)
  })

  it('holds a post to the account\'s own limit when one is given', () => {
    const text = 'a'.repeat(600)
    expect(validateTextForPlatform('mastodon', text).valid).toBe(false)
    const roomy = validateTextForPlatform('mastodon', text, 5000)
    expect(roomy).toMatchObject({ valid: true, maxLength: 5000 })
    expect(validateTextForPlatform('mastodon', 'a'.repeat(300), 280).valid).toBe(false)
  })
})
