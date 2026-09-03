/**
 * Tagging rewrites text a person wrote, so every rule here exists to stop it
 * doing something the author would not expect.
 */
import { tagOwnLinks, tagPostText } from '@/lib/social-utm'

const site = { platform: 'linkedin' as const, website: 'https://antwork.io' }

describe('tagOwnLinks', () => {
  it('tags a link on our own domain', () => {
    expect(tagOwnLinks('see https://antwork.io/pricing', site)).toBe(
      'see https://antwork.io/pricing?utm_source=linkedin&utm_medium=social'
    )
  })

  it('leaves other people\'s links completely alone', () => {
    // Appending parameters to someone else's URL is rude, and can break their
    // routing. This is the rule that matters most.
    const text = 'via https://www.uneed.best/tool/antwork and https://news.ycombinator.com/item?id=1'
    expect(tagOwnLinks(text, site)).toBe(text)
  })

  it('never overwrites a parameter the author set', () => {
    const out = tagOwnLinks('https://antwork.io/x?utm_source=newsletter', site)
    expect(out).toContain('utm_source=newsletter')
    expect(out).not.toContain('utm_source=linkedin')
    // Still fills what is missing.
    expect(out).toContain('utm_medium=social')
  })

  it('adds the campaign only when the post has one', () => {
    expect(tagOwnLinks('https://antwork.io/', site)).not.toContain('utm_campaign')
    expect(tagOwnLinks('https://antwork.io/', { ...site, campaignId: 'launch' }))
      .toContain('utm_campaign=launch')
  })

  it('does not swallow the punctuation after a link', () => {
    // `(see antwork.io/pricing)` — capture the ')' into the URL and the
    // rewritten link 404s.
    const out = tagOwnLinks('(see https://antwork.io/pricing).', site)
    expect(out.endsWith(').')).toBe(true)
    expect(out).toContain('/pricing?utm_source=linkedin')
  })

  it('treats www and subdomains as ours', () => {
    expect(tagOwnLinks('https://www.antwork.io/a', site)).toContain('utm_source=')
    expect(tagOwnLinks('https://blog.antwork.io/a', site)).toContain('utm_source=')
  })

  it('does nothing without a website, or without links', () => {
    const noSite = { platform: 'linkedin' as const }
    expect(tagOwnLinks('https://antwork.io/a', noSite)).toBe('https://antwork.io/a')
    expect(tagOwnLinks('no links here', site)).toBe('no links here')
  })

  it('accepts a website stored without a scheme', () => {
    expect(tagOwnLinks('https://antwork.io/a', { ...site, website: 'antwork.io' }))
      .toContain('utm_source=linkedin')
  })
})

describe('tagPostText — fail open', () => {
  it('ships the post untagged rather than breaching a character limit', () => {
    // Threads caps at 500. Sit just under it so the ~40 tag characters would
    // push it over. A failed publish is never worth an attribution parameter.
    const text = 'x'.repeat(470) + ' https://antwork.io/a'
    const out = tagPostText(text, { platform: 'threads', website: 'antwork.io' })
    expect(out).toBe(text)
    expect(out).not.toContain('utm_source')
  })

  it('tags freely on X, where every URL counts as 23 characters', () => {
    // X weights links, so UTMs are free there however long the URL gets. The
    // length check runs through validateTextForPlatform precisely so this is
    // not reimplemented — and disagreed with — here.
    const text = 'y'.repeat(240) + ' https://antwork.io/a-fairly-long-path-here'
    const out = tagPostText(text, { platform: 'x', website: 'antwork.io' })
    expect(out).toContain('utm_source=x')
  })
})
