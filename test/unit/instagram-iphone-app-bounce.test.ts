/**
 * On an iPhone, Continue to Instagram can open the Instagram app, which can
 * send the person straight back without reaching our callback. The Instagram
 * check on Connections and the connect link page say, before Continue, to log
 * in at instagram.com in Safari first; the connect link page raises it again
 * on a return with no outcome.
 */
jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
jest.mock('@/i18n/routing', () => ({ Link: () => null }))
jest.mock('@/lib/analytics', () => ({ trackEvent: jest.fn() }))

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isIPhone } from '@/components/socials/instagram-account-check'

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
const ANDROID =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36'
const IPAD_DESKTOP_MODE =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15'

describe('isIPhone', () => {
  it('is true for an iPhone only', () => {
    expect(isIPhone(IPHONE)).toBe(true)
    expect(isIPhone(ANDROID)).toBe(false)
    expect(isIPhone(IPAD_DESKTOP_MODE)).toBe(false)
  })
})

describe('the Safari log-in line', () => {
  const read = (path: string) => readFileSync(join(__dirname, '../..', path), 'utf8')

  it('exists in both locales', () => {
    for (const locale of ['en', 'es']) {
      const messages = JSON.parse(read(`src/messages/${locale}.json`))
      expect(messages.socials.instagramCheck.appBounce).toMatch(/instagram\.com/)
      expect(messages.socials.instagramCheck.appBounce).toMatch(/Safari/)
    }
  })

  it('shows in the Instagram check on an iPhone', () => {
    const source = read('src/components/socials/instagram-account-check.tsx')
    expect(source).toMatch(/iPhone && \(\s*<p[^>]*>\{t\('appBounce'\)\}/)
  })

  it('shows on the connect link page and again after a return with no outcome', () => {
    const source = read('src/app/[locale]/(public)/connect/[platform]/page.tsx')
    expect(source).toContain("if (igOnIPhone) markConnectStarted('instagram')")
    expect(source).toMatch(/watchConnectReturn\([\s\S]*setBounced\(true\)/)
    expect(source).toMatch(/igOnIPhone && bounced && \(/)
  })
})
