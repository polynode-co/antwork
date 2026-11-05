import { consentRequired } from '@/lib/consent-region'
import { cookielessSource } from '@/lib/signup-acquisition'
import { GET } from '@/app/api/consent-region/route'

describe('consentRequired', () => {
  it('asks in the EU, the EEA, the UK and Switzerland', () => {
    for (const code of ['ES', 'DE', 'FR', 'IE', 'NO', 'IS', 'LI', 'GB', 'CH']) {
      expect(consentRequired(code)).toBe(true)
    }
  })

  it('does not ask elsewhere', () => {
    for (const code of ['US', 'MX', 'IN', 'BR', 'JP']) {
      expect(consentRequired(code)).toBe(false)
    }
  })

  it('asks when the country is missing or unknown', () => {
    // Local runs, dev without the header, anything the load balancer could not place.
    expect(consentRequired(null)).toBe(true)
    expect(consentRequired(undefined)).toBe(true)
    expect(consentRequired('')).toBe(true)
    expect(consentRequired(' es ')).toBe(true)
  })
})

describe('GET /api/consent-region', () => {
  it('answers from X-Client-Region and is never cached', async () => {
    const us = GET(new Request('https://antwork.io/api/consent-region', { headers: { 'x-client-region': 'US' } }))
    expect(await us.json()).toEqual({ consent: false, country: 'US' })
    expect(us.headers.get('cache-control')).toBe('private, no-store')
    const none = GET(new Request('https://antwork.io/api/consent-region'))
    expect(await none.json()).toEqual({ consent: true, country: null })
    const odd = GET(new Request('https://antwork.io/api/consent-region', { headers: { 'x-client-region': 'not-a-country' } }))
    expect(await odd.json()).toEqual({ consent: true, country: null })
  })
})

describe('cookielessSource', () => {
  it('keeps UTM tags, the referring domain and the landing path without its query', () => {
    expect(
      cookielessSource({
        utmSource: 'linkedin',
        utmCampaign: 'launch',
        referringDomain: 'news.ycombinator.com',
        landingUrl: 'https://antwork.io/es/oauth/consent?code=secret',
        timeZone: 'Europe/Madrid',
      }),
    ).toEqual({
      utm_source: 'linkedin',
      utm_campaign: 'launch',
      referring_domain: 'news.ycombinator.com',
      landing_path: '/es/oauth/consent',
    })
  })

  it('is empty without a source or with an unparseable landing URL', () => {
    expect(cookielessSource(undefined)).toEqual({})
    expect(cookielessSource({ landingUrl: 'not a url' })).toEqual({})
  })
})
