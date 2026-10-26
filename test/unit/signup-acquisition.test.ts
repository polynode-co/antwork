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

  it('reads the AI client off a sign-in link heading to its consent screen, not the mail app', () => {
    const consent = 'https://antwork.io/oauth/consent?code=abc&client_id=mcp_x&client_name=ChatGPT&scope=read'
    const finish = `https://antwork.io/auth/finish?returnUrl=${encodeURIComponent(consent)}`
    const verify = `https://antwork.io/verify-email?mode=signIn&oobCode=x&continueUrl=${encodeURIComponent(finish)}&lang=en`
    for (const landingUrl of [verify, finish]) {
      expect(describeChannel({ referringDomain: 'com.google.android.gm', landingUrl })).toBe(
        'AI assistant (ChatGPT connector, signed in through the email link opened from com.google.android.gm)',
      )
    }
    expect(describeChannel({ referringDomain: '$direct', landingUrl: verify })).toBe(
      'AI assistant (ChatGPT connector, signed in through the email link)',
    )
  })

  it('keeps a real sign-in link long enough to read the client from it', () => {
    // In the shape a real sign-in link arrives in: continueUrl raw, returnUrl encoded twice.
    const landingUrl =
      'https://antwork.io/verify-email?apiKey=k&mode=signIn&oobCode=EXAMPLEoobCode0000000000000000000000000000000000000000' +
      '&continueUrl=https://antwork.io/auth/finish?returnUrl%3Dhttps%253A%252F%252Fantwork.io%252Foauth%252Fconsent%253Fcode%253DEXAMPLEconsentCode0000000000000000000000000' +
      '%2526client_id%253Dmcp_EXAMPLEclientId00000000000000000%2526client_name%253DChatGPT%2526scope%253Dread%252Bwrite%252Bpublish%252Bmedia' +
      '%2526state%253Doauth_s_00000000000000000000000000000000%2526expires_at%253D1790000000&lang=en'
    const ctx = sanitizeSignupContext({ referringDomain: 'com.google.android.gm', landingUrl })
    expect(describeChannel(ctx)).toBe(
      'AI assistant (ChatGPT connector, signed in through the email link opened from com.google.android.gm)',
    )
    expect(describeLanding(ctx)).toBe('antwork.io/verify-email')
  })

  it('does not call a sign-in link with no consent screen an email campaign', () => {
    const finish = `https://antwork.io/auth/finish?returnUrl=${encodeURIComponent('https://antwork.io/home')}`
    expect(
      describeChannel({ referringDomain: 'com.google.android.gm', landingUrl: `https://antwork.io/es/verify-email?continueUrl=${encodeURIComponent(finish)}` }),
    ).toBe('Unknown (their first page was the sign-in email link opened from com.google.android.gm, so they found us on another device or browser)')
    // Any other first page keeps the referrer's reading.
    expect(describeChannel({ referringDomain: 'com.google.android.gm', landingUrl: 'https://antwork.io/blog/x' })).toBe(
      'Email (com.google.android.gm)',
    )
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
