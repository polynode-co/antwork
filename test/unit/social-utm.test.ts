/**
 * Tagging rewrites text a person wrote, so every rule here exists to stop it
 * doing something the author would not expect.
 */
import { tagOwnLinks, tagPostText } from '@/lib/social-utm'

const site = { platform: 'linkedin' as const, website: 'antwork.io' }

describe('bare domains — how people actually write links', () => {
  // The first version of this matcher required `https?://` and so tagged
  // NOTHING: real LinkedIn posts wrote the bare domain. Caught by the
  // first live test, from the draft "look into antwork.io".
  it('tags a bare domain with no scheme', () => {
    expect(tagOwnLinks('look into antwork.io', site)).toBe(
      'look into antwork.io?utm_source=linkedin&utm_medium=social'
    )
  })

  it('tags a bare domain with a path', () => {
    expect(tagOwnLinks('antwork.io/features/mcp-apps', site)).toBe(
      'antwork.io/features/mcp-apps?utm_source=linkedin&utm_medium=social'
    )
  })

  it('keeps the author\'s spelling — a bare link stays bare', () => {
    // Rewriting to `https://antwork.io/` would work, and would visibly not be
    // what they typed.
    const out = tagOwnLinks('Check it out: antwork.io', site)
    expect(out).not.toContain('https://')
    expect(out.startsWith('Check it out: antwork.io?')).toBe(true)
  })

  it('still handles a full URL', () => {
    expect(tagOwnLinks('https://antwork.io/pricing', site)).toBe(
      'https://antwork.io/pricing?utm_source=linkedin&utm_medium=social'
    )
  })
})

describe('what must never be touched', () => {
  it('leaves other people\'s links alone, bare or schemed', () => {
    const text = 'via https://www.uneed.best/tool/antwork and producthunt.com/posts/x'
    expect(tagOwnLinks(text, site)).toBe(text)
  })

  it('does not match our host inside a longer domain', () => {
    // `notantwork.io` contains `antwork.io`. The lookbehind is what stops it.
    expect(tagOwnLinks('see notantwork.io/x', site)).toBe('see notantwork.io/x')
  })

  it('does not match an email address at our domain', () => {
    expect(tagOwnLinks('mail hi@antwork.io', site)).toBe('mail hi@antwork.io')
  })

  it('never overwrites a parameter the author set', () => {
    const out = tagOwnLinks('antwork.io/x?utm_source=newsletter', site)
    expect(out).toContain('utm_source=newsletter')
    expect(out).not.toContain('utm_source=linkedin')
    expect(out).toContain('utm_medium=social')
  })

  it('adds nothing twice', () => {
    const once = tagOwnLinks('antwork.io/a', site)
    expect(tagOwnLinks(once, site)).toBe(once)
  })
})

describe('shape of the rewritten link', () => {
  it('does not swallow the punctuation after a link', () => {
    const out = tagOwnLinks('(see antwork.io/pricing).', site)
    expect(out.endsWith(').')).toBe(true)
    expect(out).toContain('/pricing?utm_source=linkedin')
  })

  it('puts the query before the fragment', () => {
    // `#top?utm_source=…` would put the parameters inside the fragment, where
    // no analytics tool will ever see them.
    expect(tagOwnLinks('antwork.io/docs#install', site)).toBe(
      'antwork.io/docs?utm_source=linkedin&utm_medium=social#install'
    )
  })

  it('appends to an existing query rather than starting a new one', () => {
    expect(tagOwnLinks('antwork.io/a?ref=x', site)).toBe(
      'antwork.io/a?ref=x&utm_source=linkedin&utm_medium=social'
    )
  })

  it('treats www and subdomains as ours', () => {
    expect(tagOwnLinks('www.antwork.io/a', site)).toContain('utm_source=')
    expect(tagOwnLinks('blog.antwork.io/a', site)).toContain('utm_source=')
  })

  it('adds the campaign only when the post has one', () => {
    expect(tagOwnLinks('antwork.io/', site)).not.toContain('utm_campaign')
    expect(tagOwnLinks('antwork.io/', { ...site, campaignId: 'launch' }))
      .toContain('utm_campaign=launch')
  })

  it('does nothing without a website, or without links', () => {
    expect(tagOwnLinks('antwork.io/a', { platform: 'linkedin' })).toBe('antwork.io/a')
    expect(tagOwnLinks('no links here', site)).toBe('no links here')
  })

  it('accepts a website stored with a scheme and www', () => {
    expect(tagOwnLinks('antwork.io/a', { ...site, website: 'https://www.antwork.io' }))
      .toContain('utm_source=linkedin')
  })
})

describe('tagPostText — fail open', () => {
  it('ships untagged rather than breaching a character limit', () => {
    // Threads caps at 500. A failed publish is never worth an attribution tag.
    const text = 'x'.repeat(470) + ' antwork.io/a'
    const out = tagPostText(text, { platform: 'threads', website: 'antwork.io' })
    expect(out).toBe(text)
    expect(out).not.toContain('utm_source')
  })

  it('tags freely on X, where every URL counts as 23 characters', () => {
    const text = 'y'.repeat(240) + ' antwork.io/a-fairly-long-path-here'
    expect(tagPostText(text, { platform: 'x', website: 'antwork.io' }))
      .toContain('utm_source=x')
  })
})

describe('sourceOnly (first comments)', () => {
  it('adds only utm_source, never the medium or the campaign id', () => {
    expect(
      tagOwnLinks("It's live: https://antwork.io/live", {
        platform: 'linkedin',
        website: 'antwork.io',
        campaignId: 'camp-abc123',
        sourceOnly: true,
      })
    ).toBe("It's live: https://antwork.io/live?utm_source=linkedin")
  })
})
