/**
 * The "where from" lines of the admin signup email (lib/signup-acquisition.ts).
 * Everything arrives from the browser, so the sanitiser and the classifier are
 * what stand between a client payload and an email in Iker's inbox.
 */
import {
  countryForTimeZone,
  describeChannel,
  describeCountry,
  describeLanding,
  sanitizeSignupContext,
} from '@/lib/signup-acquisition'

describe('signup acquisition', () => {
  it.each([
    [{ referringDomain: '$direct' }, 'Direct (no referrer)'],
    [{ referringDomain: 'www.google.com' }, 'Search (google.com)'],
    [{ referringDomain: 'google.es' }, 'Search (google.es)'],
    [{ referringDomain: 'com.google.android.googlequicksearchbox' }, 'Search (com.google.android.googlequicksearchbox)'],
    [{ referringDomain: 'com.google.android.gm' }, 'Email (com.google.android.gm)'],
    [{ referringDomain: 'claude.ai' }, 'AI assistant (claude.ai)'],
    [{ referringDomain: 'gemini.google.com' }, 'AI assistant (gemini.google.com)'],
    [{ referringDomain: 'com.linkedin.android' }, 'Social (com.linkedin.android)'],
    [{ referringDomain: 't.co' }, 'Social (t.co)'],
    [{ referringDomain: 'microsoft.com' }, 'Referral (microsoft.com)'],
    [{ referringDomain: 'www.uneed.best' }, 'Referral (uneed.best)'],
    [{ referringDomain: 'antwork.io' }, 'Unknown (their first recorded page view already came from antwork.io)'],
    [{}, 'Not captured (analytics blocked or not loaded)'],
    [{ referringDomain: 'google.com', utmSource: 'uneed', utmMedium: 'directory' }, 'Campaign (utm: uneed / directory)'],
  ])('%j → %s', (ctx, expected) => {
    expect(describeChannel(ctx)).toBe(expected)
  })

  it('names the country from the browser time zone, legacy aliases included', () => {
    expect(countryForTimeZone('Europe/Amsterdam')).toEqual({ code: 'NL', name: 'Netherlands' })
    expect(countryForTimeZone('Asia/Calcutta')?.code).toBe('IN')
    expect(describeCountry({ timeZone: 'Europe/Madrid' })).toBe('Spain (from browser time zone Europe/Madrid)')
    expect(describeCountry({ timeZone: 'UTC' })).toBe('Unknown (browser time zone UTC)')
    expect(describeCountry({})).toBe('Not captured')
  })

  it('never mails the one-time OAuth code from a consent-page landing', () => {
    const landing = describeLanding({
      landingUrl: 'https://antwork.io/oauth/consent?code=SECRET&client_name=Claude',
    })
    expect(landing).toBe('antwork.io/oauth/consent')
    expect(describeLanding({ landingUrl: 'https://antwork.io/#use-cases' })).toBe('antwork.io/#use-cases')
    expect(describeLanding({ landingUrl: 'not a url' })).toBeNull()
  })

  it('clamps and flattens whatever the client sends', () => {
    const ctx = sanitizeSignupContext({
      referringDomain: 'evil.com\r\nBcc: someone@else.com',
      timeZone: 'x'.repeat(1000),
      utmSource: 42,
    })
    expect(ctx.referringDomain).not.toMatch(/[\r\n]/)
    expect(ctx.timeZone).toHaveLength(300)
    expect(ctx.utmSource).toBeUndefined()
    expect(sanitizeSignupContext('nope')).toEqual({})
  })
})
