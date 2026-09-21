import { classifyChannel } from '@/lib/analytics/channel'

/**
 * Every case here is a referrer string of the shape the classifier meets.
 */
describe('classifyChannel', () => {
  const at = (referringDomain: string | null, extra = {}) =>
    classifyChannel({ referringDomain, host: 'antwork.io', ...extra })

  it('calls our own domain internal, not a source', () => {
    // Our own domain, the second largest "source" in the raw
    // breakdown, and not acquisition at all.
    expect(at('antwork.io')).toBe('internal')
    expect(at('dev.antwork.io')).toBe('internal')
    expect(at('www.antwork.io')).toBe('internal')
  })

  it('handles the fully-qualified form with a trailing dot', () => {
    // `antwork.io.` can show up as its own separate row in the data,
    // split off from the domain they actually visited.
    expect(at('antwork.io.')).toBe('internal')
  })

  it('calls an OAuth return internal', () => {
    expect(at('accounts.google.com')).toBe('internal')
  })

  it('does NOT treat github as an auth return', () => {
    // GitHub's OAuth lands on github.com, and so does a link from a README.
    // The host cannot separate them, so the real channel wins.
    expect(at('github.com')).toBe('referral')
  })

  it('gives AI assistants their own channel', () => {
    // The channel the AEO work exists to win. Folded into `referral` you would
    // not notice it doubling.
    expect(at('chatgpt.com')).toBe('ai_assistant')
    expect(at('claude.ai')).toBe('ai_assistant')
    expect(at('perplexity.ai')).toBe('ai_assistant')
  })

  it('recognises search, including regional and in-app forms', () => {
    expect(at('www.google.com')).toBe('organic_search')
    expect(at('www.bing.com')).toBe('organic_search')
    expect(at('pe.search.yahoo.com')).toBe('organic_search')
    // Android in-app referrers arrive as package names, not hostnames.
    expect(at('com.google.android.googlequicksearchbox')).toBe('organic_search')
  })

  it('recognises social, including the mobile apps', () => {
    expect(at('www.linkedin.com')).toBe('social')
    expect(at('com.linkedin.android')).toBe('social')
    expect(at('www.threads.com')).toBe('social')
    expect(at('x.com')).toBe('social')
  })

  it('recognises email clients', () => {
    expect(at('com.google.android.gm')).toBe('email')
    expect(at('mail.google.com')).toBe('email')
  })

  it('leaves an unknown site as a referral', () => {
    expect(at('www.uneed.best')).toBe('referral')
    expect(at('sumodir.com')).toBe('referral')
    expect(at('bowora.com')).toBe('referral')
  })

  it('reads no referrer as direct', () => {
    expect(at('$direct')).toBe('direct')
    expect(at(null)).toBe('direct')
    expect(at('')).toBe('direct')
  })

  it('lets an explicit tag beat inference', () => {
    // The only signal a browser cannot strip, and the only one we set. A
    // tagged link from a social app is still social even if the referrer is
    // gone entirely — which is the whole reason to tag.
    expect(at('$direct', { utmMedium: 'social', utmSource: 'linkedin' })).toBe('social')
    expect(at('$direct', { utmMedium: 'email' })).toBe('email')
    expect(at('www.google.com', { utmMedium: 'cpc' })).toBe('paid_search')
    expect(at('$direct', { utmMedium: 'cpc', utmSource: 'linkedin.com' })).toBe('paid_social')
  })

  it('treats a tagged link with no referrer as a referral, not direct', () => {
    // Someone put a utm_source on it, so it came from somewhere.
    expect(at('$direct', { utmSource: 'newsletter-week-12' })).toBe('referral')
  })

  it('keeps a tagged directory listing out of social', () => {
    // `producthunt.com` is in SOCIAL_HOSTS, so before `utm_medium=referral` was
    // handled this returned 'social'
    // for a directory. Any listing hosted on a social,
    // search or email host had the same trap.
    expect(at('www.producthunt.com', { utmMedium: 'referral', utmSource: 'producthunt' })).toBe('referral')
    expect(at('$direct', { utmMedium: 'referral', utmSource: 'uneed' })).toBe('referral')
    expect(at('www.uneed.best', { utmMedium: 'referral', utmSource: 'uneed' })).toBe('referral')
  })

  it('lets an AI assistant outrank our own referral tag', () => {
    // The assistant is the acquisition; the listing it cited is just the page
    // it happened to find. Collapsing this into referral hides the channel
    // it came through.
    expect(at('chatgpt.com', { utmMedium: 'referral', utmSource: 'glama' })).toBe('ai_assistant')
  })

  it('still calls an untagged social referrer social', () => {
    // The new rule keys on the tag, so inference is untouched without one.
    expect(at('www.producthunt.com')).toBe('social')
    expect(at('www.linkedin.com')).toBe('social')
  })

  it('is case and prefix insensitive', () => {
    expect(at('WWW.LinkedIn.COM')).toBe('social')
    expect(at('  ChatGPT.com  ')).toBe('ai_assistant')
  })
})
