/**
 * The account's channel, recorded server-side at sign-up (#3289):
 * `lib/acquisition.ts` (what is recorded) and `lib/acquisition-carry.ts` (how
 * the visit's source survives sign-in without a cookie).
 */
import {
  acquisitionProperties,
  aiClientAcquisition,
  aiClientSource,
  buildAcquisition,
  touchFromContext,
} from '@/lib/acquisition'
import {
  CARRY_PARAM,
  carryFromUrl,
  carryUtm,
  decodeCarry,
  encodeCarry,
  utmFromUrl,
} from '@/lib/acquisition-carry'
import { withReturnUrl } from '@/lib/auth-redirect'
import { refLabel, signupSource } from '@/lib/signup-acquisition'
import { readFileSync } from 'fs'
import { join } from 'path'

const ORIGIN = 'https://antwork.io'

describe('touchFromContext', () => {
  it.each([
    [{ referringDomain: '$direct', landingUrl: `${ORIGIN}/` }, { source: '(direct)', medium: '(none)', landing_path: '/' }],
    [
      { referringDomain: 'www.google.com', landingUrl: `${ORIGIN}/es/blog/x?q=1` },
      { source: 'google.com', medium: 'organic', referrer_domain: 'google.com', landing_path: '/es/blog/x' },
    ],
    [{ referringDomain: 'chatgpt.com' }, { source: 'chatgpt.com', medium: 'ai_referral', referrer_domain: 'chatgpt.com' }],
    [{ referringDomain: 'com.linkedin.android' }, { source: 'com.linkedin.android', medium: 'social', referrer_domain: 'com.linkedin.android' }],
    [{ referringDomain: 'uneed.best' }, { source: 'uneed.best', medium: 'referral', referrer_domain: 'uneed.best' }],
    [{ referringDomain: 'antwork.io' }, { source: '(unknown)', medium: '(none)', referrer_domain: 'antwork.io' }],
    [{}, { source: '(unknown)', medium: '(none)' }],
  ])('%j', (ctx, expected) => {
    expect(touchFromContext(ctx)).toEqual(expected)
  })

  it('takes the UTM tags over the referrer', () => {
    expect(
      touchFromContext({
        referringDomain: 'mail.google.com',
        utmSource: 'PostHog',
        utmMedium: 'email',
        utmCampaign: 'trial-ending',
        utmContent: 'cta',
      }),
    ).toEqual({
      source: 'posthog',
      medium: 'email',
      campaign: 'trial-ending',
      content: 'cta',
      referrer_domain: 'mail.google.com',
    })
  })

  it('never keeps a query string, which can hold a one-time OAuth code or an email', () => {
    const touch = touchFromContext({
      referringDomain: '$direct',
      landingUrl: `${ORIGIN}/oauth/consent?code=secret&client_name=Claude&email=a%40b.com`,
    })
    expect(touch.landing_path).toBe('/oauth/consent')
    expect(JSON.stringify(touch)).not.toMatch(/secret|a@b|%40/)
  })

  it('names a ?ref= link the source when there are no UTM tags, and keeps the label either way', () => {
    expect(touchFromContext({ referringDomain: 'github.com', landingUrl: `${ORIGIN}/?ref=github` })).toEqual({
      source: 'github',
      medium: 'referral',
      referrer_domain: 'github.com',
      landing_path: '/',
      ref: 'github',
    })
    // Without a referrer, which a browser may strip.
    expect(touchFromContext({ referringDomain: '$direct', landingUrl: `${ORIGIN}/docs?ref=GitHub` })).toMatchObject({
      source: 'github',
      medium: 'referral',
      ref: 'github',
    })
    expect(
      touchFromContext({ utmSource: 'newsletter', utmMedium: 'email', landingUrl: `${ORIGIN}/?ref=github` }),
    ).toMatchObject({ source: 'newsletter', medium: 'email', ref: 'github' })
  })

  it('never reads a referral link user id, or a malformed value, as a ref label', () => {
    expect(refLabel(`${ORIGIN}/?ref=AbCdEf0123456789XyZw01`)).toBeUndefined()
    expect(refLabel(`${ORIGIN}/?ref=${encodeURIComponent('a b@c.com')}`)).toBeUndefined()
    expect(refLabel(`${ORIGIN}/?ref=${'a'.repeat(41)}`)).toBeUndefined()
    expect(refLabel(`${ORIGIN}/`)).toBeUndefined()
    expect(refLabel(`${ORIGIN}/?ref=product-hunt`)).toBe('product-hunt')
    expect(touchFromContext({ referringDomain: 'google.com', landingUrl: `${ORIGIN}/?ref=AbCdEf0123456789XyZw01` })).toEqual({
      source: 'google.com',
      medium: 'organic',
      referrer_domain: 'google.com',
      landing_path: '/',
    })
  })

  it('puts the ref on the sign_up event and the acquisition properties', () => {
    expect(signupSource({ referringDomain: 'github.com', landingUrl: `${ORIGIN}/?ref=github&code=secret` })).toEqual({
      referring_domain: 'github.com',
      landing_path: '/',
      ref: 'github',
    })
    const props = acquisitionProperties(buildAcquisition({ first: { landingUrl: `${ORIGIN}/?ref=github` }, locale: 'en' }))
    expect(props.setOnce).toMatchObject({ acquisition_source: 'github', acquisition_medium: 'referral', acquisition_ref: 'github' })
  })

  it('does not call the sign-in email link a source', () => {
    expect(touchFromContext({ referringDomain: 'com.google.android.gm', landingUrl: `${ORIGIN}/verify-email?oobCode=x` }).source).toBe(
      '(unknown)',
    )
  })
})

describe('buildAcquisition', () => {
  it('records a web sign-up whatever the cookie choice: first touch, and the visit only when it differs', () => {
    const same = buildAcquisition({ first: { referringDomain: 'google.com' }, last: { referringDomain: 'google.com' }, locale: 'es' })
    expect(same).toEqual({ source: 'google.com', medium: 'organic', referrer_domain: 'google.com', locale: 'es' })

    // A returning visitor: first touch from search, signed up from an email.
    const returning = buildAcquisition({
      first: { referringDomain: 'google.com', landingUrl: `${ORIGIN}/es/blog/x` },
      last: { utmSource: 'newsletter', utmMedium: 'email', utmCampaign: 'nov', landingUrl: `${ORIGIN}/pricing` },
      locale: 'en',
    })
    expect(returning.source).toBe('google.com')
    expect(returning.landing_path).toBe('/es/blog/x')
    expect(returning.last_touch).toEqual({ source: 'newsletter', medium: 'email', campaign: 'nov', landing_path: '/pricing' })
  })

  it('names the AI client of a consent-screen sign-up as the source, medium ai_client', () => {
    const a = buildAcquisition({
      first: { referringDomain: '$direct', landingUrl: `${ORIGIN}/oauth/consent?code=x&client_name=ChatGPT` },
      aiClient: 'ChatGPT',
      locale: 'en',
    })
    expect(a).toMatchObject({ source: 'chatgpt', medium: 'ai_client', landing_path: '/oauth/consent' })
  })

  it('records an AI-client account with no browser at all', () => {
    expect(aiClientAcquisition('Claude', 'es')).toEqual({ source: 'claude', medium: 'ai_client', locale: 'es' })
    expect(aiClientAcquisition(undefined, 'en').source).toBe('unknown_ai_client')
  })

  it.each([
    ['Claude', 'claude'],
    ['ChatGPT', 'chatgpt'],
    ['Claude Code (antwork)', 'claude_code_antwork'],
    ['  Cursor  ', 'cursor'],
    ['', null],
    [null, null],
  ])('aiClientSource(%j) = %j, the same rule as agent-service', (name, expected) => {
    expect(aiClientSource(name)).toBe(expected)
  })
})

describe('acquisitionProperties', () => {
  it('sets first touch once and the visit on every sign-up', () => {
    const props = acquisitionProperties(
      buildAcquisition({
        first: { referringDomain: 'google.com' },
        last: { utmSource: 'x', utmCampaign: 'c' },
        locale: 'en',
      }),
    )
    expect(props.setOnce).toEqual({
      acquisition_source: 'google.com',
      acquisition_medium: 'organic',
      acquisition_referrer_domain: 'google.com',
      acquisition_locale: 'en',
    })
    expect(props.set).toEqual({ acquisition_last_source: 'x', acquisition_last_medium: '(none)', acquisition_last_campaign: 'c' })
    expect(props.event).toEqual({ ...props.setOnce, ...props.set })
  })
})

describe('carrying the source through sign-in, with no cookie', () => {
  it('round-trips first touch and the visit, as a domain and a path only', () => {
    const raw = encodeCarry(
      { referringDomain: 'google.com', landingUrl: `${ORIGIN}/es/blog/x?email=a%40b.com`, timeZone: 'Europe/Madrid' },
      { utmSource: 'newsletter', utmCampaign: 'nov', landingUrl: `${ORIGIN}/pricing` },
    )
    expect(raw).not.toMatch(/email=|Madrid/)
    expect(decodeCarry(raw, ORIGIN)).toEqual({
      first: { referringDomain: 'google.com', landingUrl: `${ORIGIN}/es/blog/x` },
      last: { utmSource: 'newsletter', utmCampaign: 'nov', landingUrl: `${ORIGIN}/pricing` },
    })
    expect(encodeCarry({}, {})).toBe('')
  })

  it('carries a ?ref= label through sign-in, and no other part of the query', () => {
    const raw = encodeCarry({ referringDomain: 'github.com', landingUrl: `${ORIGIN}/?ref=github&email=a%40b.com` }, undefined)
    expect(raw).not.toMatch(/email|%40/)
    const back = decodeCarry(raw, ORIGIN)
    expect(back?.first).toEqual({ referringDomain: 'github.com', landingUrl: `${ORIGIN}/?ref=github` })
    expect(touchFromContext(back?.first).source).toBe('github')
    // A referral link's user id is not carried as a label.
    expect(encodeCarry({ landingUrl: `${ORIGIN}/?ref=AbCdEf0123456789XyZw01` }, undefined)).not.toMatch(/AbCdEf/)
  })

  it('reads the magic link back from any hop: /verify-email → /auth/finish', () => {
    const finish = new URL('/auth/finish', ORIGIN)
    finish.searchParams.set('returnUrl', '/home')
    finish.searchParams.set(CARRY_PARAM, encodeCarry({ referringDomain: 'reddit.com' }, undefined))
    const verify = `${ORIGIN}/verify-email?mode=signIn&oobCode=x&continueUrl=${encodeURIComponent(finish.href)}`
    expect(carryFromUrl(verify)?.first).toEqual({ referringDomain: 'reddit.com' })
    expect(carryFromUrl(finish.href)?.first).toEqual({ referringDomain: 'reddit.com' })
  })

  it('ignores a mangled or oversized carry', () => {
    expect(decodeCarry('{not json', ORIGIN)).toBeNull()
    expect(decodeCarry('x'.repeat(2001), ORIGIN)).toBeNull()
    expect(decodeCarry(JSON.stringify({ f: { p: 'https://evil.example/x' } }), ORIGIN)).toBeNull()
  })

  it('reaches the sign-in link: sendSignInLink puts it on the continue URL', () => {
    const auth = readFileSync(join(process.cwd(), 'src/components/auth/auth-context.tsx'), 'utf8')
    expect(auth).toContain('finishUrl.searchParams.set(CARRY_PARAM, carry)')
    expect(auth).toContain('lastTouch: readLastTouch()')
  })
})

describe('email links keep their UTM tags through sign-in', () => {
  it('finds tags on /login itself or inside its returnUrl', () => {
    // The lifecycle emails link `/login?returnUrl=…&utm_*`.
    expect(utmFromUrl(`${ORIGIN}/login?returnUrl=%2Fhome&utm_source=posthog&utm_campaign=trial`)).toEqual({
      utm_source: 'posthog',
      utm_campaign: 'trial',
    })
    // The pricing starter and the guard put them inside returnUrl.
    const inner = `/pricing?start=pro&utm_campaign=bf&utm_medium=email`
    expect(utmFromUrl(`${ORIGIN}/login?returnUrl=${encodeURIComponent(inner)}`)).toEqual({
      utm_campaign: 'bf',
      utm_medium: 'email',
    })
    expect(utmFromUrl(`${ORIGIN}/login`)).toEqual({})
  })

  it('puts them back on the page after sign-in, unless it has its own', () => {
    const from = new URLSearchParams('returnUrl=%2Fhome&utm_source=posthog&utm_campaign=trial')
    expect(carryUtm('/home', from)).toBe('/home?utm_source=posthog&utm_campaign=trial')
    expect(carryUtm('/es/home?to=posts#x', from)).toBe('/es/home?to=posts&utm_source=posthog&utm_campaign=trial#x')
    expect(carryUtm('/home?utm_campaign=own', from)).toBe('/home?utm_campaign=own')
    expect(carryUtm('/home', new URLSearchParams())).toBe('/home')
  })

  it('the guard already keeps them: the return URL is the whole path and query', () => {
    expect(withReturnUrl('/login', '/es/home?utm_campaign=trial')).toBe(
      `/login?returnUrl=${encodeURIComponent('/es/home?utm_campaign=trial')}`,
    )
  })

  it('names the campaign on pro_checkout_started', () => {
    const route = readFileSync(join(process.cwd(), 'src/app/api/billing/pro/checkout/route.ts'), 'utf8')
    const lib = readFileSync(join(process.cwd(), 'src/lib/billing/pro-subscription.ts'), 'utf8')
    const client = readFileSync(join(process.cwd(), 'src/lib/billing/start-pro-checkout.ts'), 'utf8')
    expect(client).toContain('readCampaign()')
    expect(route).toContain('campaign,')
    expect(lib).toContain('...(input.campaign ? { campaign: input.campaign } : {})')
  })
})
