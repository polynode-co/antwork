/**
 * The landing A/B assignment (lib/experiments/landing-assignment.ts).
 *
 * What matters is who ends up in which arm and who stays out: a bot or a
 * failed flag call must leave the visitor on control with no cookie, so the
 * experiment never counts them, and a returning visitor must keep their arm.
 */
import { NextRequest, NextResponse } from 'next/server'
import { assignLandingVariant } from '@/lib/experiments/landing-assignment'
import { LANDING_COOKIE, LANDING_FLAG } from '@/lib/experiments/landing-v4'

const getFeatureFlag = jest.fn()
jest.mock('@/lib/posthog-server-client', () => ({
  getPostHogServerClient: () => ({ getFeatureFlag }),
}))

const HUMAN_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Safari/537.36'

function req(path: string, init: { ua?: string; cookie?: string } = {}) {
  const headers: Record<string, string> = {}
  if (init.ua !== undefined) headers['user-agent'] = init.ua
  if (init.cookie) headers.cookie = init.cookie
  return new NextRequest(`https://antwork.io${path}`, { headers })
}

const cookieOf = (res: NextResponse) => res.cookies.get(LANDING_COOKIE)?.value

beforeEach(() => getFeatureFlag.mockReset())

describe('landing experiment assignment', () => {
  it('stores the arm PostHog returns, without a server-side exposure', async () => {
    getFeatureFlag.mockResolvedValue('v4')
    const res = NextResponse.next()
    await assignLandingVariant(req('/', { ua: HUMAN_UA }), res)
    expect(cookieOf(res)).toBe('v4')
    expect(getFeatureFlag).toHaveBeenCalledWith(LANDING_FLAG, expect.any(String), { sendFeatureFlagEvents: false })
  })

  it('assigns on the Spanish landing too', async () => {
    getFeatureFlag.mockResolvedValue('control')
    const res = NextResponse.next()
    await assignLandingVariant(req('/es', { ua: HUMAN_UA }), res)
    expect(cookieOf(res)).toBe('control')
  })

  it('keeps a returning visitor in their arm without asking again', async () => {
    const res = NextResponse.next()
    await assignLandingVariant(req('/', { ua: HUMAN_UA, cookie: `${LANDING_COOKIE}=v4` }), res)
    expect(getFeatureFlag).not.toHaveBeenCalled()
    expect(cookieOf(res)).toBeUndefined()
  })

  it('marks visitors the flag excludes as out, so they see control and are not counted', async () => {
    getFeatureFlag.mockResolvedValue(false)
    const res = NextResponse.next()
    await assignLandingVariant(req('/', { ua: HUMAN_UA }), res)
    expect(cookieOf(res)).toBe('out')
  })

  it('leaves no cookie when PostHog does not answer, so the next view tries again', async () => {
    getFeatureFlag.mockResolvedValue(undefined)
    const res = NextResponse.next()
    await assignLandingVariant(req('/', { ua: HUMAN_UA }), res)
    expect(cookieOf(res)).toBeUndefined()
  })

  it('never assigns a bot or a request with no user agent', async () => {
    for (const ua of [
      'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
      'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
      'facebookexternalhit/1.1',
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 HeadlessChrome/129.0 Safari/537.36',
      '',
    ]) {
      const res = NextResponse.next()
      await assignLandingVariant(req('/', { ua }), res)
      expect(cookieOf(res)).toBeUndefined()
    }
    expect(getFeatureFlag).not.toHaveBeenCalled()
  })

  it('still assigns a CUBOT phone, which is a person', async () => {
    getFeatureFlag.mockResolvedValue('v4')
    const res = NextResponse.next()
    await assignLandingVariant(req('/', { ua: 'Mozilla/5.0 (Linux; Android 12; CUBOT P60) AppleWebKit/537.36 Chrome/118 Mobile Safari/537.36' }), res)
    expect(cookieOf(res)).toBe('v4')
  })

  it('ignores every other page', async () => {
    const res = NextResponse.next()
    await assignLandingVariant(req('/pricing', { ua: HUMAN_UA }), res)
    expect(getFeatureFlag).not.toHaveBeenCalled()
    expect(cookieOf(res)).toBeUndefined()
  })

  it('lets ?lp= force an arm for previews', async () => {
    const res = NextResponse.next()
    await assignLandingVariant(req('/?lp=v4', { ua: HUMAN_UA, cookie: `${LANDING_COOKIE}=control` }), res)
    expect(cookieOf(res)).toBe('v4')
    expect(getFeatureFlag).not.toHaveBeenCalled()
  })

  it('survives a throwing flag call', async () => {
    getFeatureFlag.mockRejectedValue(new Error('network'))
    const res = NextResponse.next()
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    await expect(assignLandingVariant(req('/', { ua: HUMAN_UA }), res)).resolves.toBeUndefined()
    expect(cookieOf(res)).toBeUndefined()
    warn.mockRestore()
  })
})
